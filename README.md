# RepPlast

SaaS para representantes comerciais de indústrias de embalagens e plásticos (sacos, filmes, fitas,
frascos, bombonas, tampas e papelão): cadastro de clientes, fornecedores e produtos, montagem de
pedidos com preço calculado a partir das medidas ou da tabela da indústria, geração do PDF para a
indústria e controle de comissões.

## O que é o coração deste sistema

**O preço não é digitado — é calculado.** A fórmula do saco plástico foi extraída por engenharia
reversa de pedidos reais e é a peça mais crítica do código:

```
preço do milheiro = largura(cm) × comprimento(cm) × espessura(mm) × fator kg ÷ 10
```

Ela vive isolada em [`src/lib/precificacao.ts`](src/lib/precificacao.ts), sem I/O e sem
dependência de framework, e é testada contra os valores exatos de dois pedidos que a indústria
recebeu na vida real (ver `referencia/`). Se esses testes quebrarem, o sistema passou a calcular
diferente do mundo real — trate como incidente, não como teste chato.

Detalhe que custa dinheiro: **o total do item é calculado com o preço unitário sem arredondar.**

```
1.774,872 × 6 = 10.649,23   ← o que o pedido real traz
1.774,87  × 6 = 10.649,22   ← erraria por um centavo
```

Por isso todo valor monetário usa `Decimal`, nunca `float`.

## Rodando o projeto

```bash
npm install
npm run dev
```

### Banco de dados

O projeto usa PostgreSQL com Prisma 7 e driver adapter (`@prisma/adapter-pg`).

**Use um banco LOCAL para desenvolver.** Isso não é preferência, é medida: toda operação atravessa
uma transação de tenant (ver [`src/lib/db.ts`](src/lib/db.ts)), então uma consulta custa quatro
idas ao banco. Com o banco numa região distante — us-east-1 daqui do Brasil são 125ms por ida — a
consulta mais simples leva meio segundo, e a navegação inteira fica pastosa. O mesmo código contra
um Postgres local responde em frações de milissegundo.

Medido, varrendo cinco telas:

| | banco em us-east-1 | Postgres local |
| --- | --- | --- |
| uma consulta | ~500ms | <1ms |
| Painel | ~1500ms | ~130ms |
| cinco telas | 6856ms | 508ms |

```bash
winget install PostgreSQL.PostgreSQL.17     # Windows; no Linux/macOS use o gerenciador da casa
createdb -h localhost -U postgres repplast
```

Depois aponte o `.env` para ele e prepare o esquema:

```
DIRECT_DATABASE_URL="postgresql://postgres:SENHA@localhost:5432/repplast?sslmode=disable"
DATABASE_URL="postgresql://postgres:SENHA@localhost:5432/repplast?sslmode=disable"
APP_DB_ROLE=repplast_app
```

```bash
npx prisma migrate deploy   # aplica as migrations
npm run db:setup            # cria e verifica o papel restrito
npm run db:seed             # dados de exemplo (dev@repplast.local / repplast123)
```

Para um banco gerenciado e descartável — demonstração, CI, ou uma máquina sem Postgres — dá para
provisionar um na hora, **sem cadastro**. Ele se apaga sozinho em ~24h se não for reivindicado pela
URL de claim que o comando imprime:

```bash
npx create-db create --region us-east-1 --json
```

O `.env` guarda **duas conexões de propósito**:

| Variável | Papel | Para quê |
| --- | --- | --- |
| `DIRECT_DATABASE_URL` | dono do banco | migrations — precisam criar tabelas e policies |
| `DATABASE_URL` + `APP_DB_ROLE` | papel restrito | a aplicação |

Isso não é preciosismo: **no PostgreSQL, superusuário ignora Row Level Security**, inclusive com
`FORCE ROW LEVEL SECURITY` ligado. Se a aplicação conectasse como dono do banco, todo o isolamento
entre escritórios viraria decoração. `dbParaOrganizacao()` assume o papel de `APP_DB_ROLE` a cada
transação justamente para que as policies valham.

## O PDF do pedido

O layout **não é uma escolha de design**: foi copiado dos pedidos reais em `referencia/`. Quem
recebe já sabe onde procurar cada informação — mudar a ordem das colunas ou o nome dos rótulos só
geraria dúvida do outro lado do e-mail. Ao mexer em
[`src/lib/pdf/documento-pedido.tsx`](src/lib/pdf/documento-pedido.tsx), os quatro PDFs de
referência são o gabarito.

Dois detalhes que vieram de lá:

- **O rótulo da coluna de preço muda por família**: `MILHEIRO` no saco, `PREÇO/CX` na fita,
  `PREÇO/KG` no stretch.
- **O nome do arquivo** segue `{número}-{cliente}[-PC-{pedido do cliente}]-{data de ENTREGA}`, e
  não a data de emissão. Há teste para os quatro nomes reais.

O PDF é gerado sob demanda, nunca guardado. Como o item congela descrição, códigos e preço ao ser
criado, reimprimir um pedido antigo devolve exatamente o papel que a indústria recebeu na época.

### Envio por e-mail

O pedido sai da **caixa de e-mail do próprio representante** (Gmail, Outlook, e-mail do domínio),
por SMTP — é com ele que a indústria fala, e é para ele que ela responde. Cada usuário cadastra as
suas contas em **Configurações → Contas de e-mail**; salvar testa a conexão antes de gravar. No
Gmail, a senha é uma *senha de app* (Conta Google → Segurança → Senhas de app), não a da conta.

Quem recebe fica na indústria, em **Contatos para pedidos**: os marcados como padrão já vêm
escolhidos no envio. O diálogo deixa trocar a conta, os destinatários, mandar cópia para si e para
o cliente, editar assunto e texto e anexar mais arquivos (até 20 MB no total, o PDF incluído).
Cada envio fica registrado no pedido.

A senha da caixa é guardada cifrada (AES-256-GCM) e precisa de uma chave no `.env`:

```
EMAIL_CHAVE="..."   # node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Perder a chave só obriga cada um a digitar a senha do e-mail de novo.

Enviar o e-mail **também marca o pedido como enviado**, porque é o mesmo fato: um pedido que
chegou à indústria mas ficou "aberto" no sistema seria uma mentira no controle de comissão. O
e-mail vai primeiro; se falhar, nada é marcado.

## Nota fiscal da comissão (NFS-e)

O escritório de representação fatura a comissão: **uma nota de serviço por indústria por mês**,
com a soma do que ela pagou. Só no Solo e no Max (no Fornecedor quem paga é o cliente), e só o
administrador emite. A emissão passa pelo **Nuvem Fiscal** (`src/lib/nuvem-fiscal.ts`), com uma
conta só do RepPlast: cada escritório vira uma "empresa" lá, pelo CNPJ. O Nuvem Fiscal assina com
o certificado do escritório, transmite à prefeitura (ou ao Sistema Nacional NFS-e) e devolve PDF e
XML. O XML autorizado fica guardado no banco (`nota_fiscal.xml`) — 5 anos de guarda.

- **Configurações → Escritório → Nota fiscal da comissão**: CNPJ, inscrição municipal, endereço,
  regime e código do serviço (100901, representação comercial), e o **certificado A1** — que vai
  direto ao Nuvem Fiscal; aqui fica só a validade.
- **Comissões**, no cartão da indústria: "Emitir nota" (com o recebido do mês menos o que já saiu
  em nota), e a lista das notas com PDF, XML, "Enviar por e-mail", "Atualizar" e "Cancelar".

É opcional: sem as quatro variáveis abaixo, a nota some das telas (Configurações, Comissões e
Ajuda) e o resto funciona. Com só algumas, o servidor não sobe (`src/lib/ambiente.ts`).

```
NUVEM_FISCAL_URL="https://api.sandbox.nuvemfiscal.com.br"   # produção: https://api.nuvemfiscal.com.br
NUVEM_FISCAL_CLIENT_ID="..."        # Console do Nuvem Fiscal → Credenciais (as do sandbox, no PC)
NUVEM_FISCAL_CLIENT_SECRET="..."
NUVEM_FISCAL_AMBIENTE="homologacao" # produção: producao
```

Homologação não gera nota com valor fiscal, mas **pede um certificado A1 de verdade** do CNPJ que
emite. Os testes (`notas-fiscais/nota-fiscal.itest.ts`) não chamam o provedor: ele é simulado.

### Testar a tela sem conta e sem certificado: o modo simulado

Só no PC: `NUVEM_FISCAL_AMBIENTE="simulado"` no `.env`, **sozinha** (sem as outras três). O
Nuvem Fiscal vira um de mentira (`src/lib/nuvem-fiscal-simulado.ts`): nada sai do computador, as
telas mostram a faixa "Modo simulado" e o PDF sai carimbado "sem valor fiscal". A produção recusa
o valor na subida, e fora do `next dev` ele não liga.

- Certificado: qualquer arquivo terminado em `.pfx`, com qualquer senha — a senha `errada` mostra
  a recusa.
- Descrição da nota com a palavra **recusar**: a prefeitura recusa, com o motivo.
- Com a palavra **demorar**: a nota fica "processando" por 30 segundos — para ver o "Atualizar".
- O que foi emitido fica na memória do servidor: reiniciar volta a numeração simulada ao início.

## Autenticação

Login por e-mail e senha. A senha é guardada com `scrypt`, que já vem no Node — sem dependência
externa para algo tão sensível. A sessão é um cookie assinado com HMAC que carrega **apenas o id
do usuário**: quem manda é o banco, então desativar um escritório tem efeito imediato, sem esperar
o cookie expirar.

O `.env` precisa de uma chave de assinatura:

```
SESSAO_SECRET="uma chave aleatória com 32 caracteres ou mais"
```

Gere a sua com `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`.

O token também leva a `sessaoVersao` do usuário: redefinir a senha a soma, e toda sessão aberta com
a senha antiga cai na requisição seguinte.

### Esqueceu sua senha?

Em `/esqueci-senha` a pessoa informa o e-mail e recebe um link (`/redefinir-senha/<token>`) que vale
por **1 hora e uma vez**. O banco guarda só o hash do token. A tela responde igual com ou sem conta
para o e-mail, e o envio acontece depois da resposta, para nem o tempo denunciar quem tem conta.
Limite: 3 pedidos por e-mail e 10 por IP a cada hora.

Esse é o único e-mail que não sai da caixa do usuário (quem esqueceu a senha não tem como mandar),
e sim de um **remetente do sistema**, por qualquer SMTP (Resend, Brevo, Amazon SES, Google
Workspace…):

```
SISTEMA_SMTP_HOST="smtp.provedor.com"
SISTEMA_SMTP_PORTA="587"            # 465 liga o TLS direto
SISTEMA_SMTP_USUARIO="..."
SISTEMA_SMTP_SENHA="..."
SISTEMA_EMAIL_REMETENTE="nao-responda@seudominio.com.br"
APP_URL="https://seudominio.com.br"  # obrigatória em produção: é a base do link
```

O link nunca é montado a partir do cabeçalho `Host` da requisição — com ele, um atacante faria o
e-mail da vítima apontar para o site dele. Sem `APP_URL`, só no desenvolvimento, vale
`http://localhost:3000`. Para ver os e-mails no desenvolvimento sem enviá-los, suba um SMTP local
(`npx maildev`, interface em `http://localhost:1080`) com `SISTEMA_SMTP_HOST="localhost"` e
`SISTEMA_SMTP_PORTA="1025"`.

### Limite de tentativas

5 senhas erradas para o mesmo e-mail em 15 minutos fecham aquele e-mail por 15 minutos; 30 erros do
mesmo IP em 15 minutos fecham o IP (quem testa uma senha comum em muitas contas). Conta também
e-mail sem conta. Bloqueado, o login nem confere a senha. Entrar certo, ou redefinir a senha, zera
as falhas do e-mail. O IP vem de `x-forwarded-for`, que só é confiável atrás do proxy da hospedagem.

O guarda de sessão vive em um lugar só, [`src/app/(app)/layout.tsx`](src/app/(app)/layout.tsx), e
vale para tudo sob aquele grupo de rotas — assim **uma página nova nasce protegida**. As rotas de
arquivo (PDF, logo) não passam por layout e por isso se protegem sozinhas, respondendo 401.

Módulos que nunca podem ir para o navegador — `db`, `sessao`, `senha`, `email` — importam
`server-only`, o que transforma um import acidental em erro de build em vez de falha em produção.
Como esse pacote só é inofensivo sob a condição `react-server`, os scripts em Node puro (seed,
setup) precisam passar `--conditions react-server`.

### Monitoramento de erros

Em produção, os erros vão para o **Sentry** e viram alerta por e-mail: o 500 que nenhuma tela
tratou, todo `console.error` do servidor (cobrança recusada pelo Asaas, e-mail do sistema que não
saiu, erro inesperado de formulário) e o erro de tela no navegador. Só erros — sem rastreio de
desempenho e sem gravação de tela, que mostraria pedidos e comissões. O navegador manda pelo
próprio domínio (`/monitoramento`), então bloqueador de anúncio não derruba o envio.

```
NEXT_PUBLIC_SENTRY_DSN="https://...@o123.ingest.sentry.io/456"  # Settings → Client Keys (DSN)
SENTRY_ORG="slug-da-organizacao"
SENTRY_PROJECT="slug-do-projeto"
SENTRY_AUTH_TOKEN="sntrys_..."  # segredo do build (Vercel ou GitHub Actions): manda os source maps
SENTRY_ENVIRONMENT="producao"   # servidor; no Vercel, cai no VERCEL_ENV
NEXT_PUBLIC_SENTRY_ENVIRONMENT="producao"  # navegador, gravado no build
SENTRY_RELEASE="<commit>"       # gravado pelo build da imagem (Dockerfile)
```

O DSN e o nome do ambiente são as únicas variáveis `NEXT_PUBLIC_*`: vão para o navegador de
propósito — o DSN só permite *mandar* erros, não ler. Sem o DSN, ou fora de produção, o Sentry
fica desligado. O token, ao contrário, é segredo — nunca no repositório, no `.env` ou no servidor.
E-mail, CPF e CNPJ são mascarados antes de sair (`src/lib/monitoramento.ts`).

## Identidade visual: Papel & Tinta

**O que este sistema produz é um documento impresso.** O pedido em PDF é o que a indústria recebe,
guarda e confere — então a tela se parece com a versão boa do papel que ela gera: fundo de papel
quente, tinta quase preta, filete no lugar de cartão, número em serifada, e uma segunda tinta, o
vermelhão de carimbo.

As regras que não se quebram estão no topo de [`src/app/globals.css`](src/app/globals.css):

- **Separa-se com filete, não com caixa.** Traço de 1px, canto de 3px. Nada de cartão arredondado
  com sombra difusa.
- **O preto é a tinta principal** — é ele que preenche o botão de ação primária.
- **O vermelho é o carimbo.** Marca a aba ativa, o pedido enviado e o que é destrutivo. Nunca
  decora. Cheio significa "feito"; em contorno, "cuidado".
- **Nada brilha:** sem gradiente, sem vidro fosco, sem sombra colorida.

Toda a paleta vive em **variáveis CSS puras**, e não em classes do Tailwind: é o que permite trocar
de tema em tempo de execução. O `@theme inline` só aponta as utilidades para essas variáveis. A
ordem das regras é o que faz o tema funcionar: `:root` é claro, `prefers-color-scheme` acompanha o
sistema, e `data-tema` (a escolha do usuário) vence os dois. O escuro é **tinta invertida quente** —
marrom-preto, não azul-preto.

Todos os pares de cor passam de 4,5:1 nos dois temas, inclusive papel sobre o vermelho da aba ativa.

### A troca de aba

A barra do topo tem uma **ordem**, e a animação usa isso: ir para um item mais à direita empurra o
conteúdo para a esquerda, como virar a página de um fichário; voltar faz o contrário. Sem direção,
ir e voltar seriam a mesma animação e o movimento não diria nada.

Feito com a [View Transitions API](https://nextjs.org/docs/app/guides/view-transitions) através do
`<ViewTransition>` do React — **sem biblioteca de animação**:

| Peça | Papel |
| --- | --- |
| [`Pagina`](src/components/pagina.tsx) | envelope de cada `page.tsx`; recebe a direção pelo tipo da transição |
| [`Navegacao`](src/components/navegacao.tsx) | decide a direção pela posição na barra e nomeia o marcador |

Três detalhes que custaram tempo e viraram comentário no código:

- **O marcador existe uma vez só na árvore**, sempre dentro do item ativo. Renderizar uma lista por
  tamanho de tela duplicaria o nome de view transition, e nome repetido faz o navegador abortar a
  animação inteira.
- **`::view-transition-group` é só a moldura; quem tem pixels são as fotos.** Zerar a opacidade da
  foto antiga *e* da nova fazia o marcador sumir durante a viagem inteira.
- **O `root` precisa ser desligado.** O navegador cruza a foto de tudo o que não recebeu nome, e
  esse cruzamento se somava ao deslize: o efeito lido era um esmaecimento geral em vez de uma
  página entrando pelo lado.

O envelope fica em cada `page.tsx`, e não no layout, porque layout persiste entre navegações —
entrada e saída nunca disparariam lá. É o preço de ter a barra do topo parada enquanto o conteúdo
troca.

`prefers-reduced-motion` recebe o **estado final**, não o inicial, e o deslize lateral some inteiro.

### Tipografia

| Fonte | Papel |
| --- | --- |
| **Newsreader** | títulos e todo número de dinheiro — o gesto central da identidade |
| **IBM Plex Sans** | interface |
| **IBM Plex Mono** | medida (`99x166x0,08`), COD.FORN, descrição gerada |

### Ícones

[`lucide-react`](https://lucide.dev), em traço fino e na cor da tinta — sem placa colorida atrás,
que é vocabulário de aplicativo. Nunca emoji.

Uma armadilha vale registro: **um componente de ícone não atravessa de um Server Component para um
Client Component como prop.** O React recusa com *"Only plain objects can be passed to Client
Components"*. Onde isso acontece — [`AcaoPedido`](src/app/(app)/pedidos/[id]/acoes-status.tsx) —
passa-se o **nome** do ícone e uma tabela do lado do cliente o resolve.

O sistema completo, com o que foi adotado da consultoria de UI e o que foi recusado, está em
[`design-system/repplast/MASTER.md`](design-system/repplast/MASTER.md).

## Isolamento entre escritórios (multi-tenant)

São **duas camadas, ambas obrigatórias**:

1. O código da aplicação filtra explicitamente por `organizacaoId`.
2. O Row Level Security barra o que escapar da camada 1.

Nunca escreva uma query contando só com o RLS: se o ambiente de desenvolvimento conectar como
superusuário, um vazamento entre escritórios passaria despercebido e só apareceria em produção.

Use sempre [`dbParaOrganizacao(id)`](src/lib/db.ts) — nunca o cliente Prisma cru.
`dbAdministrativo()` existe só para seed e criação de organização nova.

## Comandos

| Comando | O que faz |
| --- | --- |
| `npm run dev` | Sobe a aplicação |
| `npm test` | Testes do motor de preço — puros, rápidos, sem banco |
| `npm run test:db` | Testes de integração, inclusive o isolamento multi-tenant |
| `npm run typecheck` | TypeScript sem emitir |
| `npm run db:setup` | Prepara e verifica o papel restrito do banco |
| `npx prisma studio` | Navegador visual dos dados |

Os testes de isolamento **se pulam com aviso** quando o papel efetivo do banco ignora RLS — assim
um ambiente limitado não vira falha enganosa. No CI (`CI=true`) o pulo vira falha.

Os testes de integração e o seed só rodam num banco **desta máquina**: com o `.env` apontado para a
nuvem, recusam. Para o ensaio num banco descartável remoto, `BANCO_DE_TESTE=descartavel`.

## Estrutura

```
src/lib/precificacao.ts   fórmula do saco, aditivos, arredondamento
src/lib/totais.ts         totalização do pedido: subtotal, IPI, total geral
src/lib/descricao.ts      descrição impressa gerada a partir das medidas
src/lib/db.ts             acesso ao banco com escopo de escritório
prisma/schema.prisma      modelo de dados
referencia/               pedidos reais que servem de fixture e de referência de layout
```

## Produção (AWS Lightsail)

A produção roda numa instância do **Lightsail** (São Paulo) com Docker: o sistema atrás do
**Caddy**, que cuida do HTTPS (Let's Encrypt), e o banco no **PostgreSQL gerenciado** do
Lightsail. O Vercel + Neon (`rep-plast.vercel.app`) continua só como demonstração e homologação,
com o Asaas sandbox.

| Arquivo | O que é |
| --- | --- |
| `Dockerfile` | A imagem: `runner` (o sistema, em modo standalone) e `migrador` (migrations + papel restrito) |
| `deploy/compose.yaml` | O sistema, o Caddy e o migrador na instância |
| `deploy/Caddyfile` | HTTPS, `www` → domínio principal, limite de 26 MB por envio |
| `deploy/publicar.sh` | Põe uma versão no ar — ou volta uma: migrations, troca, espera o `/api/saude` |
| `deploy/backup.sh` | `pg_dump` semanal para o S3 (o Lightsail guarda só 7 dias) |
| `api/rotinas/lembrete-do-teste` | A rotina diária do e-mail "o teste grátis está acabando", chamada pelo cron do host |
| `api/rotinas/conferencia-asaas` | A conferência diária de cada escritório com o Asaas, chamada pelo cron do host |
| `.github/workflows/ci.yml` | As quatro baterias num Postgres com dono sem superusuário, como o da AWS |
| `.github/workflows/deploy.yml` | Depois do CI verde na `main`: imagens no ECR e `publicar.sh` por SSH |

### Montar, uma vez

1. **Conta AWS**: MFA no usuário raiz, acesso diário pelo IAM Identity Center, AWS Budgets com
   alerta. Região `sa-east-1` em tudo.
2. **Domínio**: registrado no Registro.br, com a zona no Route 53 (os NS do Route 53 no
   Registro.br).
3. **Banco** (Lightsail → Databases): PostgreSQL **17**, a versão do PC e do cliente do `backup.sh`
   (que não copia um servidor mais novo que ele), **modo privado**, backup automático ligado. Crie
   os bancos `repplast` e `repplast_ensaio`.
4. **Instância** (Lightsail → Instances): Ubuntu 24.04, 2 GB, IP estático, firewall só 22, 80 e
   443 (SSH só por chave). Nela: Docker com o plugin compose, AWS CLI, 2 GB de swap,
   `unattended-upgrades`, e a pasta `/opt/repplast` com:
   - `app.env` (`chmod 600`): as variáveis da tabela abaixo;
   - `.env`: `REPOSITORIO=<conta>.dkr.ecr.sa-east-1.amazonaws.com/repplast`, `DOMINIO=` e
     `EMAIL_CERTIFICADO=`;
   - `rds-global-bundle.pem` (a CA da AWS, para o backup) e `backup.env`, se for usar o backup.
5. **ECR**: o repositório `repplast`, com regra de guardar as 20 últimas imagens. Um papel IAM
   para o GitHub Actions por OIDC (push nesse repositório; a condição `sub` da confiança, com os
   ids do GitHub, está no topo de `deploy.yml`) e um usuário IAM só de leitura dele para a
   instância (`aws configure` lá).
6. **Amazon SES**: o domínio verificado (DKIM publicado no Route 53), SPF e DMARC, e o pedido de
   **saída do sandbox**. As credenciais SMTP do SES vão para `SISTEMA_SMTP_*`
   (`email-smtp.sa-east-1.amazonaws.com`, porta 587).
7. **GitHub**: as variáveis do repositório e os segredos do ambiente `producao` listados no topo de
   `deploy.yml`. Enquanto `AWS_ROLE_ARN` estiver vazia, o deploy nem tenta. "Required reviewers" no
   ambiente exige aprovação a cada deploy.
8. **Ensaio**, antes de abrir: as migrations, o `db:setup` e o `npm run test:db` no
   `repplast_ensaio` (pela instância, `BANCO_DE_TESTE=descartavel`) — o banco da AWS não deixa o
   dono ignorar o RLS, e é ali que se confirma o isolamento.

### Variáveis da produção (`app.env`)

| Variável | Valor |
| --- | --- |
| `DATABASE_URL` | `postgresql://<dono>:<senha>@<endpoint>:5432/repplast?sslmode=verify-full` |
| `DIRECT_DATABASE_URL` | a mesma, com `sslmode=require` (o motor de migração do Prisma) |
| `APP_DB_ROLE` / `APP_DB_PASSWORD` | `repplast_app` e uma senha nova |
| `SESSAO_SECRET`, `EMAIL_CHAVE` | novas — nunca as do `.env` do PC (ver "Banco de dados" e "Envio por e-mail") |
| `APP_URL` | `https://<domínio>` |
| `ASAAS_URL` | `https://api.asaas.com` |
| `ASAAS_API_KEY` | a chave de produção **sem a barra** que o `.env` exige antes do `$` |
| `ASAAS_WEBHOOK_TOKEN` | inventado no painel ao cadastrar o webhook — nunca a chave de API |
| `SISTEMA_SMTP_*`, `SISTEMA_EMAIL_REMETENTE` | o SES, e um remetente do domínio (`nao-responda@…`) |
| `ROTINA_TOKEN` | novo, só dela (`openssl rand -hex 32`) — autoriza o cron a chamar a rotina diária |
| `NUVEM_FISCAL_*` | opcionais, as quatro juntas: `https://api.nuvemfiscal.com.br`, as credenciais de produção e `producao` (ver "Nota fiscal da comissão") |
| `SENTRY_ENVIRONMENT` | `producao` |

Um `NOME=valor` por linha, **sem aspas e sem barra antes do `$`**: o compose lê o arquivo como está
escrito (`format: raw`), diferente do `.env` do PC.

Faltou alguma, ou está errada (`APP_DB_ROLE` vazio, chave com a barra, `APP_URL` sem https)? O
servidor **não sobe** e diz qual (`src/lib/ambiente.ts`) — e o deploy volta para a versão anterior.

O fuso não vai no `app.env`: a imagem já traz `TZ=America/Sao_Paulo` (`Dockerfile`). "Hoje", o mês
atual e a data do PDF da proposta e do pedido saem do relógio do servidor, e em UTC eles viram o dia
às 21h. Se o fuso não valer, o servidor também não sobe. O Vercel não deixa trocar o fuso: na
demonstração, depois das 21h, as datas já são as de amanhã.

### O webhook do Asaas de produção

Painel do Asaas → Integrações → Webhooks: URL `https://<domínio>/api/asaas/webhook`, o token de
`ASAAS_WEBHOOK_TOKEN` e os eventos de `scripts/tunel-webhook.mjs` (`CHECKOUT_PAID`,
`SUBSCRIPTION_CREATED`, `PAYMENT_*`, `SUBSCRIPTION_DELETED`/`INACTIVATED`…). Sem o
`SUBSCRIPTION_CREATED`, a assinatura não se liga ao escritório — e o escritório nos 7 dias grátis,
que não paga nada no checkout, nem abre (`lib/asaas-webhook.ts`).

### A rotina diária (lembrete do teste grátis)

Dois dias antes da primeira cobrança, o administrador em teste recebe um e-mail com a data, o
valor e como cancelar (`lib/lembrete-do-teste.ts`) — os Termos prometem. Quem dispara é o cron do
host, uma vez por dia, às 9h de Brasília (12h UTC), de dentro do container: o `ROTINA_TOKEN` sai
do próprio `app.env`, e o segredo nem passa pelo host.

```
0 12 * * *  cd /opt/repplast && docker compose exec -T app node -e "fetch('http://127.0.0.1:3000/api/rotinas/lembrete-do-teste',{method:'POST',headers:{authorization:'Bearer '+process.env.ROTINA_TOKEN}}).then(async r=>console.log(new Date().toISOString(),r.status,await r.text()))" >> $HOME/repplast-rotina.log 2>&1
```

Cada escritório recebe uma vez só: chamar duas vezes no mesmo dia não repete o e-mail. Faltou um
dia (o servidor fora do ar), o do dia seguinte ainda chega antes da cobrança.

### A conferência diária com o Asaas

O Asaas repete o webhook que falha, mas depois de várias falhas **pausa a fila inteira** — e um
evento que o sistema não soube ligar ao escritório nunca muda nada. Toda manhã, às 7h de Brasília
(10h UTC), cada escritório é comparado com a assinatura dele no Asaas
(`lib/conferencia-asaas.ts`), e o que o aviso perdido teria feito, a conferência faz:

- **libera** quem tem cobrança paga e nenhuma vencida, e estava bloqueado (aguardando ou em atraso);
- **bloqueia** quem tem cobrança vencida (vira "em atraso") ou a assinatura encerrada no Asaas
  (vira "cancelada", com o prazo do mês pago, se houver) — perguntando ao Asaas duas vezes antes;
- **liga** a assinatura nova de quem assinou de novo e o aviso não ligou.

Só grava se o escritório não mudou desde a leitura (o webhook pode chegar no meio). Não corrige,
só **alerta**: o valor da mensalidade diferente do plano com os prepostos ativos, o escritório
cancelado com a assinatura ainda cobrando no Asaas, e o escritório liberado sem assinatura
nenhuma. Toda correção e todo alerta vão para o Sentry; a resposta inteira, com os nomes, fica no
log do cron, na instância.

```
0 10 * * *  cd /opt/repplast && docker compose exec -T app node -e "fetch('http://127.0.0.1:3000/api/rotinas/conferencia-asaas',{method:'POST',headers:{authorization:'Bearer '+process.env.ROTINA_TOKEN}}).then(async r=>console.log(new Date().toISOString(),r.status,await r.text()))" >> $HOME/repplast-conferencia.log 2>&1
```

**Escritório sem cobrança.** Quem usa o sistema sem pagar, por decisão sua, leva a marca
`semCobranca` e fica fora da conferência — sem ela, vira o alerta "liberado sem nenhuma
assinatura" todo dia. O Val & Amaral já nasce marcado (migration `escritorio_sem_cobranca`). Para
marcar outro, no banco, com o escape administrativo (o escritório não consegue se marcar sozinho):

```sql
SELECT set_config('app.bypass_rls', 'on', false);
UPDATE organizacao SET "semCobranca" = true WHERE nome = 'Nome do escritório';
```

### Ver os escritórios

Não há tela para isso no sistema: a lista sai de um comando na instância — o dono do banco
com o escape do RLS, numa sessão somente leitura (`deploy/escritorios.sh`, que o deploy
copia). Do PC:

```
ssh -i $HOME\.ssh\repplast.pem ubuntu@<IP fixo> sh /opt/repplast/escritorios.sh
```

Cada escritório com plano, situação (ativa, em teste grátis, aguardando pagamento, em atraso,
cancelada), marca de sem cobrança, cadastro, primeira cobrança do teste, usuários ativos, pedidos e
o último pedido; e um resumo no fim. Datas no horário de Brasília.

### Publicar e voltar

O push na `main` publica sozinho, depois do CI. À mão, na instância:

```
sh /opt/repplast/publicar.sh <commit>
```

O mesmo comando, com o commit anterior, **volta** uma versão. As migrations não voltam: toda
migration tem de funcionar com o código de antes (acrescentar coluna, sim; apagar, só numa
versão seguinte).

### Restaurar o banco

- **Snapshot do Lightsail** (até 7 dias, ou um ponto no tempo): Lightsail → o banco → Backups →
  criar um banco novo a partir dele, e apontar o `DATABASE_URL` para o novo.
- **Do S3** (`backup.sh`): `pg_restore` num banco novo e vazio, e depois o migrador, que refaz o
  papel restrito e as permissões dele:

  ```
  pg_restore --no-owner --dbname "<url do banco novo>" repplast-….dump
  ```

  O dump é que precisa do `app.bypass_rls` (o `backup.sh` já liga): com o RLS forçado, o dono do
  banco da AWS não vê as linhas, e o `pg_dump` recusa a tabela. Na restauração os dados entram
  antes das policies, que vêm no fim do arquivo. Conferido num banco com dono sem superusuário.

Ensaie a restauração antes de abrir para clientes, e depois a cada trimestre.

