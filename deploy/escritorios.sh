#!/bin/sh
# A lista dos escritórios, só para ler: plano, situação da assinatura, teste
# grátis, usuários e pedidos — mais novos primeiro, e um resumo no fim.
#
#   sh /opt/repplast/escritorios.sh
#
# Do PC, numa linha do PowerShell:
#
#   ssh -i $HOME\.ssh\repplast.pem ubuntu@<IP fixo> sh /opt/repplast/escritorios.sh
#
# O sistema entra no banco com um papel que só enxerga o escritório de quem
# está logado (RLS). Aqui é o dono do banco com o escape administrativo
# (`app.bypass_rls`, o mesmo do backup.sh) numa sessão SOMENTE LEITURA: a
# consulta enxerga todos os escritórios e não consegue mudar nada. Mudar
# (marcar sem cobrança, por exemplo) continua sendo à mão — ver o README,
# "Escritório sem cobrança".
#
# Datas no horário de Brasília. "1ª cobrança" só aparece em quem ganhou o
# teste grátis: é o dia em que o Asaas cobra pela primeira vez.

set -eu
cd "$(dirname "$0")"

URL="$(sed -n 's/^DIRECT_DATABASE_URL=//p' app.env | sed 's/sslmode=require/sslmode=verify-full/')"
[ -n "$URL" ] || { echo "Sem DIRECT_DATABASE_URL no app.env."; exit 1; }

URL="$URL" docker run -i --rm \
  -e URL \
  -e PGOPTIONS="-c app.bypass_rls=on -c default_transaction_read_only=on" \
  -e PGSSLROOTCERT=/certificados/rds-global-bundle.pem \
  -v "$PWD/rds-global-bundle.pem:/certificados/rds-global-bundle.pem:ro" \
  postgres:17 \
  sh -c 'psql "$URL" -X -q -v ON_ERROR_STOP=1 -P footer=off' <<'SQL'
\echo
\echo 'Escritórios (mais novos primeiro)'
SELECT
  o.nome AS "Escritório",
  CASE o.plano WHEN 'PLUS' THEN 'Plus' WHEN 'FORNECEDOR' THEN 'Fornecedor' ELSE 'Padrão' END AS "Plano",
  CASE
    WHEN NOT o.ativa THEN 'desativado'
    WHEN o.assinatura = 'ATIVA' AND o."testeAte" > agora.utc THEN 'em teste grátis'
    WHEN o.assinatura = 'ATIVA' THEN 'ativa'
    WHEN o.assinatura = 'AGUARDANDO_PAGAMENTO' THEN 'aguardando pagamento'
    WHEN o.assinatura = 'ATRASADA' THEN 'em atraso'
    -- O último dia em que entra, como a tela mostra (`ultimoDiaDeAcesso`): o
    -- `acessoAte` é a meia-noite do vencimento, e o dia de uso é a véspera.
    WHEN o."acessoAte" > agora.utc THEN
      'cancelada, entra até ' ||
      to_char((o."acessoAte" - interval '1 millisecond') AT TIME ZONE 'UTC' AT TIME ZONE 'America/Sao_Paulo', 'DD/MM')
    ELSE 'cancelada'
  END AS "Situação",
  CASE WHEN o."semCobranca" THEN 'sim' ELSE '' END AS "Sem cobrança",
  to_char(o."criadaEm" AT TIME ZONE 'UTC' AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY') AS "Cadastro",
  coalesce(to_char(o."testeAte" AT TIME ZONE 'UTC' AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY'), '') AS "1ª cobrança",
  u.ativos AS "Usuários",
  p.total AS "Pedidos",
  coalesce(to_char(p.ultimo AT TIME ZONE 'UTC' AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY'), '') AS "Último pedido"
FROM organizacao o
CROSS JOIN (SELECT now() AT TIME ZONE 'UTC' AS utc) agora
LEFT JOIN LATERAL (
  SELECT count(*) FILTER (WHERE ativo) AS ativos FROM usuario WHERE "organizacaoId" = o.id
) u ON true
LEFT JOIN LATERAL (
  SELECT count(*) AS total, max("criadoEm") AS ultimo FROM pedido WHERE "organizacaoId" = o.id
) p ON true
ORDER BY o."criadaEm" DESC;

\echo
\echo 'Resumo'
SELECT
  count(*) FILTER (WHERE ativa AND assinatura = 'ATIVA' AND NOT "semCobranca"
                   AND NOT coalesce("testeAte" > now() AT TIME ZONE 'UTC', false)) AS "Pagando",
  count(*) FILTER (WHERE ativa AND assinatura = 'ATIVA' AND "testeAte" > now() AT TIME ZONE 'UTC') AS "Em teste",
  count(*) FILTER (WHERE ativa AND assinatura = 'ATRASADA') AS "Em atraso",
  count(*) FILTER (WHERE ativa AND assinatura = 'AGUARDANDO_PAGAMENTO') AS "Aguardando",
  count(*) FILTER (WHERE ativa AND assinatura = 'CANCELADA') AS "Canceladas",
  count(*) FILTER (WHERE ativa AND assinatura = 'ATIVA' AND "semCobranca") AS "Sem cobrança",
  count(*) AS "Total"
FROM organizacao;
\echo
SQL
