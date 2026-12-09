import { redirect } from "next/navigation";
import { UserPlus } from "lucide-react";

import { Pagina } from "@/components/pagina";
import { SoAdministrador } from "@/components/so-administrador";
import { Cabecalho, formatarMoeda } from "@/components/ui";
import { ehPlanoFornecedor, nomesDaEquipe, PLANOS, temEquipe, valorMensal } from "@/lib/planos";
import { escopoAtual } from "@/lib/sessao";
import { emTesteGratis, escreverDia } from "@/lib/teste-gratis";

import { inscreverPreposto } from "../acoes";
import { FormularioPreposto, PREPOSTO_VAZIO } from "../formulario";

export default async function PaginaNovoPreposto() {
  const { ehAdmin, plano, db, organizacaoId } = await escopoAtual();
  const nomes = nomesDaEquipe(plano);

  // O mesmo porteiro da lista: preposto não inscreve preposto, e fora do Plus
  // a lista é que explica o que falta.
  if (!ehAdmin) {
    return (
      <SoAdministrador
        oQue={`Cuidar da equipe de ${nomes.varios} — acesso, comissão e clientes de cada um — é com o administrador do ${nomes.casa}. A sua comissão está em Comissões.`}
        voltar={{ href: "/comissoes", rotulo: "Ver a sua comissão" }}
      />
    );
  }
  if (!temEquipe(plano)) redirect("/prepostos");

  const [industrias, ativos, organizacao] = await Promise.all([
    db.fornecedor.findMany({
      where: { organizacaoId, ativo: true },
      orderBy: { nome: "asc" },
      select: { id: true, nome: true },
    }),
    db.usuario.count({ where: { organizacaoId, papel: "REPRESENTANTE", ativo: true } }),
    db.organizacao.findUnique({
      where: { id: organizacaoId },
      select: { asaasAssinaturaId: true, assinatura: true, testeAte: true },
    }),
  ]);

  // Do quarto preposto em diante, cada um soma na mensalidade — dito antes de
  // inscrever, e não descoberto na fatura. `inscreverPreposto` sobe no Asaas.
  const agora = valorMensal(plano, ativos);
  const depois = valorMensal(plano, ativos + 1);
  // Nos 7 dias grátis ainda não há fatura paga: o valor novo é o da primeira cobrança.
  const quando =
    organizacao?.testeAte && emTesteGratis(organizacao)
      ? `já na primeira cobrança, em ${escreverDia(organizacao.testeAte)}`
      : "já na fatura em aberto, sem cobrança proporcional";
  const aviso =
    organizacao?.asaasAssinaturaId && !agora.equals(depois)
      ? (ehPlanoFornecedor(plano)
          ? `Cada pessoa soma ${formatarMoeda(PLANOS.FORNECEDOR.precoMensal.toString())} na mensalidade. `
          : `O escritório já usa os ${PLANOS.PLUS.prepostosInclusos} prepostos inclusos no ${PLANOS.PLUS.nome}. `) +
        `Com este, a mensalidade sobe de ${formatarMoeda(agora.toString())} para ` +
        `${formatarMoeda(depois.toString())}, ${quando}.`
      : null;

  return (
    <Pagina>
      <Cabecalho
        voltar={{ href: "/prepostos", rotulo: nomes.Varios }}
        icone={UserPlus}
        titulo={`Novo ${nomes.um}`}
        descricao="Ele entra com o próprio e-mail e senha, e passa a ver apenas os clientes, pedidos e comissões que são dele."
      />
      <FormularioPreposto
        acao={inscreverPreposto}
        valores={PREPOSTO_VAZIO}
        industrias={industrias}
        rotuloEnvio={`Inscrever ${nomes.um}`}
        novo
        aviso={aviso}
        planoFornecedor={ehPlanoFornecedor(plano)}
      />
    </Pagina>
  );
}
