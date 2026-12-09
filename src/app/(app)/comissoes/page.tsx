import Decimal from "decimal.js";
import Link from "next/link";
import { Factory, HandCoins, Hourglass, PiggyBank, Send, Users } from "lucide-react";

import {
  BotaoLink,
  Cabecalho,
  Cartao,
  Celula,
  Emblema,
  EstadoVazio,
  GradeTotais,
  LinhaDado,
  Painel,
  Placa,
  Segmentado,
  Tabela,
  Total,
  ValorLinha,
  formatarMoeda,
  formatarPercentual,
} from "@/components/ui";
import {
  competenciaDe,
  metaVigente,
  progressoDaMeta,
} from "@/lib/comissao";
import {
  acertoDoPedido,
  adiadosDaCompetencia,
  canceladosDaCompetencia,
  contarPedidos,
  mesesComMetaBatida,
  metasDoUsuario,
  pedidosDaCompetencia,
  pendentesAnteriores,
  percentualDoPedido,
  porDataDoItem,
  percentualPrepostoDoPedido,
  prepostoDoPedido,
  repassesLancados,
  resumirComissao,
  saldosDeRepasse,
  type PedidoDaComissao,
  type RepasseLancado,
  type SaldoComPedidos,
} from "@/lib/comissao-consulta";
import { competenciaDoItem, nomeDaCompetencia } from "@/lib/adiamento";
import { ratearComissao } from "@/lib/comissao";
import { mesDoRecebimento } from "@/lib/parcelas";
import { prepostosComCor } from "@/lib/cores-prepostos";
import { escreverNumeroBr } from "@/lib/numero-br";
import { ehPlanoFornecedor, nomesDaEquipe } from "@/lib/planos";
import { escopoAtual } from "@/lib/sessao";
import { descricaoSugerida, valorSugerido } from "@/lib/nota-fiscal";
import { avisoDoAmbienteFiscal, notaFiscalConfigurada } from "@/lib/nuvem-fiscal";

import { ASSINATURAS_DA_CONTA } from "@/lib/conta-email";

import {
  atualizarNotaFiscal,
  cancelarNotaFiscal,
  emitirNotaDaComissao,
  enviarNotaPorEmail,
} from "../notas-fiscais/acoes";
import { NotasDaIndustria, type NotaDaIndustria } from "./notas-da-industria";

import {
  definirMeta,
  desfazerParcelas,
  desmarcarNaoPago,
  desmarcarParcelaNaoPaga,
  excluirRepasse,
  marcarNaoPago,
  marcarParcelaNaoPaga,
  registrarRepasse,
  salvarAcerto,
  salvarAcertoParcela,
  salvarEntrega,
  salvarParcelas,
} from "./acoes";
import { LinhaComissao } from "./acerto";
import { MARCADOR_DO_MES, type AcoesDaLinha, type LinhaPedido } from "./linha";
import { chaveDaLinha } from "./busca";
import { BuscaComissao, GrupoDaBusca, LinhaDoTotal } from "./busca-comissao";
import { explicarDiferenca, pedidosNaoPagos } from "./diferenca";
import { colunasDaComissao } from "./colunas";
import { FiltroIndustria } from "./filtro-industria";
import { ordemDoParametro, ordenarPorNumero, type OrdemComissao } from "./ordem";
import { PainelMeta } from "./painel-meta";
import { ResumoDaIndustria } from "./resumo-da-industria";
import { LinhaRepasse, ResumoRepasse, ValoresDaLinha, type DadosRepasse } from "./repasse";
import { Pagina } from "@/components/pagina";
import { NavegadorMes, nomeDoMes } from "@/components/navegador-mes";

/**
 * O endereço da tela num mês, com a indústria escolhida — ou sem, em "Todas" —
 * e a ordem das linhas. Trocar de mês leva a indústria e a ordem junto:
 * conferir o extrato da mesma indústria mês a mês não pede escolher de novo.
 * A ordem de sempre, pela entrega, fica fora do endereço.
 */
function endereco(mes: string, fornecedor: string | null, ordem: OrdemComissao): string {
  const parametros = new URLSearchParams({ mes });
  if (fornecedor) parametros.set("fornecedor", fornecedor);
  if (ordem !== "entrega") parametros.set("ordem", ordem);
  return `/comissoes?${parametros}`;
}

/** "1 pedido", "8 pedidos" — no lugar do "pedido(s)" de formulário. */
function plural(n: number, palavra: string): string {
  return `${n} ${palavra}${n === 1 ? "" : "s"}`;
}

/** "+R$ 640,40", "-R$ 94,45", "R$ 0,00" — o sinal diz de que lado ficou. */
function comSinal(valor: Decimal): string {
  return `${valor.isPositive() && !valor.isZero() ? "+" : ""}${formatarMoeda(valor.toString())}`;
}

export default async function PaginaComissoes({ searchParams }: PageProps<"/comissoes">) {
  const parametros = await searchParams;
  const competencia =
    typeof parametros.mes === "string" && /^\d{4}-\d{2}$/.test(parametros.mes)
      ? parametros.mes
      : competenciaDe(new Date());

  // A indústria das tabelas (`filtro-industria.tsx`). Só filtra o que se vê:
  // as contas do mês continuam de todas.
  const pedida = typeof parametros.fornecedor === "string" ? parametros.fornecedor : null;

  // A ordem das linhas de cada indústria (`ordem.ts`): pela entrega, como
  // sempre, ou pelo número do pedido, para conferir o extrato.
  const ordem = ordemDoParametro(parametros.ordem);

  const { organizacaoId, db, ehAdmin, usuarioId, plano } = await escopoAtual();
  /*
   * Plano Fornecedor: a empresa é a indústria, e o pedido nasce com 100% —
   * o "previsto" do administrador é a venda inteira, e quem paga é o cliente.
   * A conta é a mesma; mudam as palavras, e a coluna do % some (seria 100 em
   * todas as linhas).
   */
  const pagaOCliente = ehPlanoFornecedor(plano);
  const equipe = nomesDaEquipe(plano);
  const comPercentual = ehAdmin && !pagaOCliente;

  const [metas, pedidos, cancelados, adiados, pendentes, repasses, prepostos] = await Promise.all([
    metasDoUsuario(db, usuarioId),
    pedidosDaCompetencia(db, organizacaoId, competencia, ehAdmin ? null : usuarioId),
    canceladosDaCompetencia(db, organizacaoId, competencia, ehAdmin ? null : usuarioId),
    // O pagamento que atrasou (`lib/adiamento.ts`): os deste mês que contam em
    // outro, e os não pagos de meses que já passaram. Os dois para APARECER.
    adiadosDaCompetencia(db, organizacaoId, competencia, ehAdmin ? null : usuarioId),
    pendentesAnteriores(db, organizacaoId, competencia, ehAdmin ? null : usuarioId),
    repassesLancados(db, organizacaoId, ehAdmin ? null : usuarioId),
    // Os nomes de quem tem saldo sem ter vendido nada no mês, e a ordem de
    // cadastro, que decide a cor de cada um. Só o admin lista.
    ehAdmin ? prepostosComCor(db, organizacaoId) : Promise.resolve([]),
  ]);

  /*
   * As duas consultas que dependem da primeira leva, juntas: o saldo de repasse
   * e os meses de meta batida não dependem um do outro, e em sequência a tela
   * esperava pela soma dos dois.
   */
  /*
   * A nota fiscal da comissão (`notas-fiscais/acoes.ts`): só o administrador,
   * só onde a indústria paga comissão, e só com a emissão ligada no servidor.
   */
  const comNota = ehAdmin && !pagaOCliente && notaFiscalConfigurada();
  const [configFiscal, notasDoMes, contasDeEnvio, contatosDasIndustrias] = comNota
    ? await Promise.all([
        db.configuracaoFiscal.findUnique({ where: { organizacaoId }, select: { certificadoValidoAte: true } }),
        db.notaFiscal.findMany({
          where: { organizacaoId, competencia },
          orderBy: { criadoEm: "asc" },
          select: {
            id: true,
            fornecedorId: true,
            numero: true,
            valor: true,
            status: true,
            motivo: true,
            emitidaEm: true,
            criadoEm: true,
          },
        }),
        // As caixas de quem está olhando, para mandar a nota à indústria.
        db.contaEmail.findMany({
          where: { usuarioId },
          orderBy: [{ padrao: "desc" }, { criadoEm: "asc" }],
          select: { id: true, email: true, nomeExibicao: true, padrao: true, assinaturas: ASSINATURAS_DA_CONTA },
        }),
        db.contatoFornecedor.findMany({
          where: { fornecedorId: { in: [...new Set([...pedidos, ...adiados].map((p) => p.fornecedor.id))] } },
          orderBy: { ordem: "asc" },
          select: { id: true, fornecedorId: true, nome: true, setor: true, email: true, padrao: true },
        }),
      ])
    : [null, [], [], []];
  const DATA_DA_NOTA = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" });
  const bloqueioDaNota = !configFiscal
    ? "Para emitir a nota da comissão, preencha os dados do escritório em Configurações → Nota fiscal."
    : !configFiscal.certificadoValidoAte
      ? "Para emitir, mande o certificado digital em Configurações → Nota fiscal."
      : configFiscal.certificadoValidoAte < new Date()
        ? `O certificado digital venceu em ${DATA_DA_NOTA.format(configFiscal.certificadoValidoAte)}. Mande o novo em Configurações → Nota fiscal.`
        : competencia > competenciaDe(new Date())
          ? "A nota deste mês só pode ser emitida quando ele começar."
          : null;

  const [saldos, batidos] = await Promise.all([
    saldosDeRepasse(db, organizacaoId, competencia, pedidos, repasses, ehAdmin ? null : usuarioId),
    // A marquinha verde do seletor: os meses batidos, da primeira meta até hoje.
    mesesComMetaBatida(db, organizacaoId, usuarioId, ehAdmin, metas, competenciaDe(new Date())),
  ]);

  /*
   * A soma é dos ENVIADOS, e só deles.
   *
   * O cancelado desce junto para a lista mais abaixo, porque a pergunta "cadê o
   * pedido da TITANPET deste mês?" merece a resposta "foi cancelado" em vez do
   * silêncio de uma linha que sumiu. Mas ele não passa por aqui: `resumirComissao`
   * vê apenas `pedidos`, e é esta variável que alimenta as quatro caixas, a meta
   * e o rateio por preposto.
   */
  const total = resumirComissao(pedidos);

  /*
   * As mesmas quatro caixas para os dois papéis, com números diferentes: o
   * administrador vê o que as INDÚSTRIAS pagam — a soma exata dos cartões das
   * indústrias, mais abaixo —, o preposto vê o que cabe a ele. Mostrar ao
   * preposto o total do escritório seria mostrar dinheiro que não é dele.
   *
   * O topo do administrador era o que fica com o escritório, e os cartões, o
   * total: a Diferença lá em cima não batia com nada da tela (a Qualyplast com
   * +640 e o topo com 509, em outubro/2026). O que fica com o escritório desceu
   * para o detalhe das caixas.
   */
  const vista = ehAdmin
    ? {
        previsto: total.valor,
        recebido: total.recebido,
        aAcertar: total.aAcertar,
        diferenca: total.diferenca,
        nosAcertados: total.diferencaNosAcertados,
      }
    : {
        previsto: total.previstoDoPreposto,
        recebido: total.recebidoDoPreposto,
        aAcertar: total.aAcertarDoPreposto,
        diferenca: total.diferencaDoPreposto,
        nosAcertados: total.diferencaNosAcertadosDoPreposto,
      };

  /*
   * Agrupa por indústria, mantendo a ordem alfabética.
   *
   * O cancelado entra na LISTA do grupo e fica de fora do `resumo`: é o mesmo
   * corte do total geral, um nível abaixo. Sem isso, a soma da indústria não
   * bateria com a soma das linhas que ela mostra.
   *
   * Na ordem por número, o cancelado entra no lugar do número dele; na de
   * sempre, as linhas seguem como vieram — pela entrega, cancelados no fim.
   *
   * O de pagamento ADIADO para outro mês entra do mesmo jeito: na lista, no
   * lugar da data dele, e fora do `resumo` — ele soma no mês em que a indústria
   * paga, e lá aparece de novo, contando.
   */
  const foraDaSoma = new Set(adiados);
  const porFornecedor = [
    ...Map.groupBy(
      [...[...pedidos, ...adiados].sort(porDataDoItem), ...cancelados],
      (p) => p.fornecedor.id,
    ).entries(),
  ]
    .map(([, doFornecedor]) => {
      const naSoma = doFornecedor.filter((p) => p.status === "ENVIADO" && !foraDaSoma.has(p));
      return {
        fornecedor: doFornecedor[0].fornecedor,
        pedidos: ordem === "numero" ? ordenarPorNumero(doFornecedor) : doFornecedor,
        resumo: resumirComissao(naSoma),
        pendentes: contarPedidos(naSoma.filter((p) => acertoDoPedido(p) === null)),
        pagos: contarPedidos(naSoma.filter((p) => acertoDoPedido(p) !== null)),
      };
    })
    .sort((a, b) => a.fornecedor.nome.localeCompare(b.fornecedor.nome, "pt-BR"));

  /*
   * A indústria escolhida. Sem pedido neste mês ela não está em `porFornecedor`,
   * mas continua escolhida — a pessoa trocou de mês olhando a mesma indústria, e
   * a tela diz que ela não teve pedido em vez de mostrar as outras caladas. O
   * nome vem do cadastro; id que não é de indústria nenhuma (link velho, URL
   * mexida à mão) é ignorado e a tela mostra todas.
   */
  const noMes = pedida ? porFornecedor.find((g) => g.fornecedor.id === pedida) : undefined;
  const ausente =
    pedida && !noMes
      ? await db.fornecedor.findFirst({ where: { id: pedida, organizacaoId }, select: { id: true, nome: true } })
      : null;
  const escolhida = noMes ? noMes.fornecedor.id : (ausente?.id ?? null);
  const visiveis = escolhida ? porFornecedor.filter((g) => g.fornecedor.id === escolhida) : porFornecedor;

  /*
   * Agrupa por preposto. Pedido da casa (sem preposto) fica de fora: ele já
   * aparece no "fica com o escritório". Cancelado também não entra — esta
   * tabela é de quanto cada um rendeu, e o cancelado rendeu nada.
   *
   * Entra também quem não vendeu no mês mas tem saldo de repasse: dívida de
   * agosto não pode sumir da tela em setembro só porque setembro foi fraco.
   */
  const cores = new Map(prepostos.map((u) => [u.id, u.cor]));

  const pedidosPorPreposto = Map.groupBy(
    pedidos.filter((p) => prepostoDoPedido(p)),
    (p) => prepostoDoPedido(p)!.id,
  );
  const nomes = new Map([
    ...prepostos.map((u) => [u.id, u.nome] as const),
    ...pedidos.flatMap((p) => {
      const preposto = prepostoDoPedido(p);
      return preposto ? [[preposto.id, preposto.nome] as const] : [];
    }),
  ]);

  const porPreposto = [...new Set([...pedidosPorPreposto.keys(), ...saldos.keys()])]
    .filter((id) => {
      const saldo = saldos.get(id);
      return (
        pedidosPorPreposto.has(id) ||
        (saldo !== undefined && !(saldo.aRepassar.isZero() && saldo.pago.isZero()))
      );
    })
    .map((id) => ({
      id,
      dados: {
        ...montarRepasse(
          nomes.get(id) ?? equipe.Um,
          cores.get(id) ?? null,
          pedidosPorPreposto.get(id) ?? [],
          saldos.get(id),
          repasses.filter((r) => r.prepostoId === id),
          competencia,
          ehAdmin,
        ),
        pagaOCliente,
      },
    }))
    .sort((a, b) => a.dados.nome.localeCompare(b.dados.nome, "pt-BR"));

  // O mesmo, na tela do preposto: só o dele — `saldos` já veio filtrado.
  const meuRepasse =
    !ehAdmin && (pedidos.length > 0 || saldos.has(usuarioId))
      ? {
          ...montarRepasse(
            "",
            null,
            pedidos,
            saldos.get(usuarioId),
            // Já vieram só os dele (`repassesLancados` com o preposto).
            repasses,
            competencia,
            false,
          ),
          pagaOCliente,
        }
      : null;

  const hoje = new Date().toISOString().slice(0, 10);
  // O que cada linha precisa saber da tela: o mês dela, o de hoje e o endereço
  // dos outros meses — para o selo do pagamento adiado levar até lá.
  const tela = {
    mes: competencia,
    hoje: competenciaDe(new Date()),
    enderecoDoMes: endereco(MARCADOR_DO_MES, escolhida, ordem),
  };

  // O que fica com o escritório só diz algo quando difere do total: num mês
  // sem preposto, seria o mesmo número repetido embaixo.
  const comFatiaDePreposto = ehAdmin && !total.previstoDoPreposto.isZero();

  // Os pedidos com alguma parte ainda sem acerto — o cancelado não entra (não
  // há o que a indústria pague), e duas parcelas do mesmo pedido contam uma vez.
  const pendentesDoMes = contarPedidos(pedidos.filter((p) => acertoDoPedido(p) === null));
  const pagosDoMes = contarPedidos(pedidos.filter((p) => acertoDoPedido(p) !== null));

  /*
   * A meta DESTE mês, de quem está olhando — não a de hoje. É o que deixa
   * conferir um mês antigo contra o alvo que ele tinha na época.
   */
  const vigente = metaVigente(metas, competencia);
  const meta = vigente?.valor ?? null;
  /*
   * A meta acompanha o RECEBIDO: é o que de fato entrou, não o que deve entrar.
   * E, para o administrador, o que FICA com ele — a fatia do preposto não é
   * dele. É a conta de `mesesComMetaBatida`, a das marquinhas do seletor.
   */
  const alcancado = ehAdmin ? total.recebidoDoEscritorio : total.recebidoDoPreposto;
  const progresso = progressoDaMeta(meta, alcancado);

  const colunas = colunasDaComissao(comPercentual);

  /*
   * Cada linha das tabelas, montada uma vez — e é dela que sai também o índice
   * da busca: o que a busca acha é exatamente o que a linha mostra (o preposto
   * só entra na tela do administrador, porque só lá `paraLinha` o põe).
   */
  /*
   * O que o "Emitir nota" já traz: o recebido do mês menos o que já saiu em
   * nota, e a descrição com os pedidos pagos (todos os do mês, se nenhum foi
   * pago ainda — a indústria que pede a nota antes de pagar).
   */
  const sugestaoDaNota = (fornecedorId: string, recebido: Decimal, doFornecedor: PedidoDaComissao[]) => {
    const naSoma = doFornecedor.filter((p) => p.status === "ENVIADO" && !foraDaSoma.has(p));
    const pagos = naSoma.filter((p) => acertoDoPedido(p) !== null);
    const valor = valorSugerido(
      recebido.toString(),
      notasDoMes
        .filter((nota) => nota.fornecedorId === fornecedorId)
        .map((nota) => ({ status: nota.status, valor: nota.valor.toString() })),
    );
    return {
      valor: valor.isZero() ? "" : escreverNumeroBr(valor.toFixed(2), 2, 2),
      descricao: descricaoSugerida(
        competencia,
        (pagos.length > 0 ? pagos : naSoma).map((p) => p.numero),
      ),
    };
  };

  const grupos = visiveis.map((grupo) => ({
    ...grupo,
    linhas: grupo.pedidos.map((pedido) => ({
      pedido,
      linha: paraLinha(pedido, ehAdmin, cores, tela, foraDaSoma.has(pedido) ? "adiada-daqui" : "no-mes", pagaOCliente),
    })),
  }));

  /*
   * Os não pagos de meses anteriores, com a indústria escolhida quando há uma.
   * Ficam FORA da busca e dos totais: são de outros meses, e estão aqui só
   * para a dívida da indústria não sumir quando o mês vira.
   */
  const linhasPendentes = pendentes
    .filter((p) => !escolhida || p.fornecedor.id === escolhida)
    .map((pedido) => ({ pedido, linha: paraLinha(pedido, ehAdmin, cores, tela, "pendente", pagaOCliente) }));
  const indiceDaBusca = grupos.flatMap(({ fornecedor, linhas }) =>
    linhas.map(({ linha }) => ({
      chave: chaveDaLinha(linha.id, linha.parcela?.numero ?? null),
      pedidoId: linha.id,
      fornecedorId: fornecedor.id,
      numero: linha.numero,
      cliente: linha.apelidoCliente,
      preposto: linha.preposto,
    })),
  );

  return (
    <Pagina>
      <Cabecalho
        icone={PiggyBank}
        titulo="Comissões"
        descricao={
          !pagaOCliente
            ? "Conta a partir do envio do pedido; cancelar tira da conta. A meta é sua — não da indústria."
            : ehAdmin
              ? "O que os clientes pagam e a comissão de cada vendedor. Conta a partir do envio do pedido; cancelar tira da conta."
              : "A sua comissão sobre as suas vendas. Conta a partir do envio do pedido; cancelar tira da conta."
        }
      />

      {/*
        O mês é a legenda da página inteira, não um controle dentro dela: fica
        centralizado, com as setas discretas de cada lado — como o cabeçalho de
        uma folha de apuração.
      */}
      <NavegadorMes
        competencia={competencia}
        href={(mes) => endereco(mes, escolhida, ordem)}
        destaques={batidos}
        rotuloDestaque="meta batida"
        className="mb-7"
      />

      <PainelMeta
        competencia={competencia}
        meta={meta}
        nomeDoMes={nomeDoMes(competencia).toLowerCase()}
        herdadaDe={
          vigente && vigente.desde !== competencia ? nomeDoMes(vigente.desde).toLowerCase() : null
        }
        alcancado={alcancado.toNumber()}
        // A meta é do que fica com o escritório; o Recebido logo abaixo é o
        // total das indústrias. Sem dizer, os dois pareceriam discordar.
        nota={comFatiaDePreposto ? `o que fica com o ${equipe.casa}, sem a parte dos ${equipe.varios}` : undefined}
        progresso={progresso?.percentual ?? null}
        batida={progresso?.batida ?? false}
        falta={progresso?.falta.toNumber() ?? null}
        definirMeta={definirMeta.bind(null, competencia)}
      />

      {/*
        Previsto e recebido lado a lado, e a diferença entre eles — recebido
        menos previsto, a conta que se faz de cabeça olhando as duas caixas.
        "A acertar" é uma PARTE dela (o que ainda não foi pago), e a frase
        embaixo diz qual é a outra, para as duas não serem lidas como a mesma
        coisa contada duas vezes.
      */}
      {porFornecedor.length > 0 && (
        <div className="mb-5">
          <GradeTotais>
            <Total
              rotulo={pagaOCliente && ehAdmin ? "Vendido" : "Previsto"}
              valor={formatarMoeda(vista.previsto.toString())}
              detalhe={
                comFatiaDePreposto
                  ? `fica com o ${equipe.casa} ${formatarMoeda(total.previstoDoEscritorio.toString())}`
                  : plural(contarPedidos(pedidos), "pedido")
              }
            />
            <Total
              rotulo="Recebido"
              valor={formatarMoeda(vista.recebido.toString())}
              detalhe={
                comFatiaDePreposto
                  ? `fica com o ${equipe.casa} ${formatarMoeda(total.recebidoDoEscritorio.toString())}`
                  : pendentesDoMes === 0
                    ? "tudo pago"
                    : pagosDoMes === 1
                      ? "1 pedido pago"
                      : `${pagosDoMes} pedidos pagos`
              }
            />
            <Total
              rotulo="Diferença"
              valor={comSinal(vista.diferenca)}
              // Vermelho abaixo do previsto, verde acima — o padrão do app. O
              // quanto disso é só espera, a frase embaixo diz.
              tom={vista.diferenca.isZero() ? undefined : vista.diferenca.isNegative() ? "perigo" : "verde"}
              detalhe={pagaOCliente && ehAdmin ? "recebido − vendido" : "recebido − previsto"}
            />
            <Total
              rotulo="A acertar"
              valor={formatarMoeda(vista.aAcertar.toString())}
              detalhe={pendentesDoMes === 0 ? "tudo pago" : pedidosNaoPagos(pendentesDoMes)}
            />
          </GradeTotais>
          <p className="mt-3 text-corpo text-tinta-2 leading-relaxed numerico">
            {explicarDiferenca({
              diferenca: vista.diferenca,
              aAcertar: vista.aAcertar,
              nosAcertados: vista.nosAcertados,
              pendentes: pendentesDoMes,
              quem: pagaOCliente ? "os clientes" : porFornecedor.length === 1 ? "a indústria" : "as indústrias",
            })}
          </p>
        </div>
      )}

      {/*
        O que sai para cada preposto no mês — é por esta lista que o
        administrador paga, e é nela que lança o pagamento. Só aparece quando há
        preposto: num escritório de uma pessoa só, seria um cartão dizendo que
        ela deve a si mesma.
      */}
      {ehAdmin && porPreposto.length > 0 && (
        <Cartao className="p-5 sm:p-6 mb-5">
          <div className="titulo-regra mb-2">
            <Placa icone={Users} tom="lilas" pequena />
            <h2 className="text-realce font-semibold">Por {equipe.um}</h2>
          </div>
          {/* A palavra que mais confundia, explicada uma vez, em cima de todas. */}
          <p className="text-corpo text-tinta-2 leading-relaxed mb-5">
            <strong className="font-semibold text-tinta">Liberado</strong> é a parte do {equipe.um} no que{" "}
            {pagaOCliente ? "os clientes já pagaram" : "a indústria já pagou"} — é isso que você{" "}
            {pagaOCliente ? "paga a ele" : "repassa"}. Toque em “Pagar” para lançar o pagamento.
          </p>

          <Painel>
            {porPreposto.map(({ id, dados }) => (
              <LinhaRepasse
                key={id}
                dados={dados}
                registrar={registrarRepasse.bind(null, id, competencia)}
                sugestao={
                  dados.aRepassar > 0 ? escreverNumeroBr(dados.aRepassar.toFixed(2), 2, 2) : ""
                }
                hoje={hoje}
                nomeDoMes={nomeDoMes(competencia)}
              />
            ))}

            {/* O resto é do escritório, nas mesmas colunas de previsto e liberado:
                é com esses números que os de cima se comparam. */}
            <LinhaDado className="bg-folha">
              <span className="text-corpo font-medium flex-1">Fica com o {equipe.casa}</span>
              <ValoresDaLinha>
                <ValorLinha
                  className="sm:w-28"
                  valor={formatarMoeda(total.previstoDoEscritorio.toString())}
                  nota="previsto"
                />
                <ValorLinha
                  className="sm:w-28"
                  valor={formatarMoeda(total.recebidoDoEscritorio.toString())}
                  nota="recebido"
                />
                {/* Só no computador: guardam as colunas de pago, saldo e a
                    seta das linhas de cima, para os valores caírem embaixo
                    dos deles. No celular, a grade já alinha sozinha. */}
                <div className="hidden sm:block w-28" aria-hidden="true" />
                <div className="hidden sm:block w-28" aria-hidden="true" />
                {/* A largura do botão "Pagar" (`LARGURA_DO_BOTAO`, em `repasse.tsx`). */}
                <div className="hidden sm:block w-32" aria-hidden="true" />
              </ValoresDaLinha>
            </LinhaDado>
          </Painel>
        </Cartao>
      )}

      {/* O preposto vê o próprio repasse: quanto o escritório já pagou a ele. */}
      {meuRepasse && (
        <Cartao className="p-5 sm:p-6 mb-5">
          <div className="titulo-regra mb-5">
            <Placa icone={HandCoins} tom="lilas" pequena />
            <h2 className="text-realce font-semibold">
              {pagaOCliente ? "Pagamento do fornecedor" : "Repasse do escritório"}
            </h2>
          </div>
          <ResumoRepasse dados={meuRepasse} />
        </Cartao>
      )}

      {linhasPendentes.length > 0 && (
        <Cartao className="p-5 sm:p-6 mb-5">
          <div className="flex items-start gap-3 mb-4">
            <Placa icone={Hourglass} tom="pessego" pequena />
            <div className="min-w-0">
              <h2 className="text-realce font-semibold">Pendentes de meses anteriores</h2>
              <p className="text-corpo text-tinta-2 mt-0.5 leading-relaxed">
                {plural(contarPedidos(pendentes), "pedido")} que {pagaOCliente ? "o cliente" : "a indústria"} ainda
                não pagou. Cada um soma no mês dele, em “A acertar” — aqui é só para não sumir de vista.
                {ehAdmin &&
                  (pagaOCliente
                    ? " Quando o cliente pagar, toque em “Lançar acerto” e diga em que mês foi: o valor passa a contar nele."
                    : " Quando ela pagar, toque em “Lançar acerto” e diga em que mês foi: a comissão passa a contar nele.")}
              </p>
            </div>
          </div>

          <Tabela colunas={colunas} larguraMinima="min-w-200" className="tabela-cartoes">
            {linhasPendentes.map(({ pedido, linha }) => (
              <LinhaComissao
                key={`${pedido.id}:${pedido.parcela?.id ?? ""}`}
                pedido={linha}
                comPercentual={comPercentual}
                acoes={acoesDaLinha(pedido)}
                enderecoDoMes={tela.enderecoDoMes}
              />
            ))}
          </Tabela>
        </Cartao>
      )}

      {/* Com uma indústria só no mês não há o que escolher — a não ser voltar a
          "Todas", quando a escolhida não teve pedido. */}
      {(porFornecedor.length > 1 || escolhida) && (
        <FiltroIndustria
          industrias={porFornecedor.map((g) => ({
            id: g.fornecedor.id,
            nome: g.fornecedor.nome,
            pedidos: contarPedidos(g.pedidos),
          }))}
          escolhida={escolhida}
          endereco={(fornecedor) => endereco(competencia, fornecedor, ordem)}
        />
      )}

      {ausente ? (
        <EstadoVazio
          icone={Factory}
          titulo={`Nenhum pedido da ${ausente.nome} em ${nomeDoMes(competencia).toLowerCase()}`}
          acao={
            <BotaoLink href={endereco(competencia, null, ordem)} variante="secundaria" tamanho="compacto">
              Ver todas as indústrias
            </BotaoLink>
          }
        >
          Troque de mês pelas setas acima — a indústria continua escolhida.
        </EstadoVazio>
      ) : porFornecedor.length === 0 ? (
        <EstadoVazio icone={Send}>
          Nenhum pedido enviado neste mês.
          <br />A comissão passa a contar quando você marca o pedido como enviado.
        </EstadoVazio>
      ) : (
        <BuscaComissao
          linhas={indiceDaBusca}
          placeholder={ehAdmin ? `Nº do pedido, cliente ou ${equipe.um}` : "Nº do pedido ou cliente"}
          onde={
            escolhida && noMes
              ? `da ${noMes.fornecedor.nome} em ${nomeDoMes(competencia).toLowerCase()}`
              : `de ${nomeDoMes(competencia).toLowerCase()}`
          }
          ordem={
            <div>
              <span className="rotulo block mb-1.5 text-tinta-2">Ordem</span>
              {/* A altura da caixa de busca, para as duas peças alinharem. */}
              <div className="flex items-center h-11">
                <Segmentado
                  nome="Ordem das linhas"
                  atual={ordem}
                  opcoes={[
                    { valor: "entrega", rotulo: "Entrega", href: endereco(competencia, escolhida, "entrega") },
                    { valor: "numero", rotulo: "Nº do pedido", href: endereco(competencia, escolhida, "numero") },
                  ]}
                />
              </div>
            </div>
          }
        >
          {/* `gap`, e não `space-y`: o cartão que a busca esconde não deixa a
              margem dele sobrando embaixo do último que ficou. */}
          <div className="flex flex-col gap-5 palco">
            {grupos.map(({ fornecedor, pedidos: doFornecedor, resumo, pendentes: semPagar, pagos, linhas }) => (
              <GrupoDaBusca key={fornecedor.id} fornecedorId={fornecedor.id}>
                <Cartao className="p-5 sm:p-6">
                  <div className="flex flex-wrap items-start justify-between gap-4 mb-4">
                    <div className="flex items-start gap-3 min-w-0">
                      <Emblema icone={Factory} tom="fraco" className="size-4" />
                      <div className="min-w-0">
                        <Link
                          href={`/fornecedores/${fornecedor.id}`}
                          className="font-semibold hover:text-carimbo transition-colors"
                        >
                          {fornecedor.nome}
                        </Link>
                        <div className="text-corpo text-tinta-2 mt-0.5 numerico">
                          {formatarMoeda(resumo.base.toString())} vendidos ·{" "}
                          {plural(contarPedidos(doFornecedor), "pedido")}
                          {comPercentual &&
                            ` · ${formatarPercentual(resumo.percentualMedio.toString())} médio`}
                        </div>
                      </div>
                    </div>

                    <ResumoDaIndustria resumo={resumo} ehAdmin={ehAdmin} pendentes={semPagar} pagos={pagos} />
                  </div>

                  {comNota && (
                    <NotasDaIndustria
                      industria={fornecedor.nome}
                      nomeDoMes={nomeDoMes(competencia).toLowerCase()}
                      bloqueio={bloqueioDaNota}
                      avisoDeTeste={avisoDoAmbienteFiscal()}
                      sugestao={sugestaoDaNota(fornecedor.id, resumo.recebido, doFornecedor)}
                      notas={notasDoMes
                        .filter((nota) => nota.fornecedorId === fornecedor.id)
                        .map(
                          (nota): NotaDaIndustria => ({
                            id: nota.id,
                            numero: nota.numero,
                            valor: formatarMoeda(nota.valor.toString()),
                            status: nota.status,
                            motivo: nota.motivo,
                            data: DATA_DA_NOTA.format(nota.emitidaEm ?? nota.criadoEm),
                            atualizar: atualizarNotaFiscal.bind(null, nota.id),
                            cancelar: cancelarNotaFiscal.bind(null, nota.id),
                            enviar: enviarNotaPorEmail.bind(null, nota.id),
                          }),
                        )}
                      emitir={emitirNotaDaComissao.bind(null, fornecedor.id, competencia)}
                      contas={contasDeEnvio}
                      contatos={contatosDasIndustrias
                        .filter((contato) => contato.fornecedorId === fornecedor.id)
                        .map(({ fornecedorId: _, ...contato }) => contato)}
                    />
                  )}

                  {/* No celular em pé, cada pedido vira cartão (`.tabela-cartoes`). */}
                  <Tabela
                    colunas={colunas}
                    larguraMinima="min-w-200"
                    className="tabela-cartoes"
                    rodape={<TotalDaIndustria resumo={resumo} ehAdmin={ehAdmin} comPercentual={comPercentual} />}
                  >
                    {linhas.map(({ pedido, linha }) => (
                      <LinhaComissao
                        key={`${pedido.id}:${pedido.parcela?.id ?? ""}`}
                        pedido={linha}
                        comPercentual={comPercentual}
                        acoes={acoesDaLinha(pedido)}
                        enderecoDoMes={tela.enderecoDoMes}
                      />
                    ))}
                  </Tabela>
                </Cartao>
              </GrupoDaBusca>
            ))}
          </div>
        </BuscaComissao>
      )}
    </Pagina>
  );
}

/**
 * A linha "Total" da indústria, nas mesmas colunas das linhas de cima.
 *
 * Sem nenhum acerto, o recebido é um traço — um "R$ 0,00" ali diria que a
 * indústria pagou zero. A diferença existe sempre: recebido − previsto, a soma
 * da coluna de cima, onde o pedido ainda não pago entra com o que falta.
 */
function TotalDaIndustria({
  resumo,
  ehAdmin,
  comPercentual,
}: {
  resumo: ReturnType<typeof resumirComissao>;
  ehAdmin: boolean;
  /** A coluna do % existe (administrador, fora do plano Fornecedor). */
  comPercentual: boolean;
}) {
  const previsto = ehAdmin ? resumo.valor : resumo.previstoDoPreposto;
  const recebido = ehAdmin ? resumo.recebido : resumo.recebidoDoPreposto;
  const diferenca = ehAdmin ? resumo.diferenca : resumo.diferencaDoPreposto;
  const algumAcerto = resumo.acertados > 0;

  return (
    // Escondida durante a busca (`LinhaDoTotal`): o total é da indústria
    // inteira, e não das linhas que ficaram à vista.
    <LinhaDoTotal className="font-semibold">
      {/* Pedido, Cliente, Prazo, Entregue — e o %, quando a coluna existe. */}
      <Celula colSpan={comPercentual ? 5 : 4} data-area="total">
        Total
      </Celula>
      <Celula alinhamento="numero" data-area="previsto" data-rotulo="Previsto">
        {formatarMoeda(previsto.toString())}
      </Celula>
      <Celula alinhamento="numero" data-area="recebido" data-rotulo="Recebido">
        {algumAcerto ? formatarMoeda(recebido.toString()) : <span className="text-tinta-3">—</span>}
      </Celula>
      <Celula
        alinhamento="numero"
        data-area="diferenca"
        data-rotulo="Diferença"
        // A mesma regra das caixas: vermelho abaixo do previsto, verde acima.
        className={diferenca.isZero() ? "" : diferenca.isNegative() ? "text-perigo" : "text-verde"}
      >
        {comSinal(diferenca)}
      </Celula>
      <Celula />
    </LinhaDoTotal>
  );
}

/**
 * As ações de uma linha, já presas ao alvo certo: na parcela, o acerto e o
 * "não pago" são DELA; a entrega e o parcelamento são sempre do pedido.
 */
function acoesDaLinha(pedido: PedidoDaComissao): AcoesDaLinha {
  const parcela = pedido.parcela?.id;

  return {
    acerto: parcela ? salvarAcertoParcela.bind(null, parcela) : salvarAcerto.bind(null, pedido.id),
    entrega: salvarEntrega.bind(null, pedido.id),
    naoPago: parcela ? marcarParcelaNaoPaga.bind(null, parcela) : marcarNaoPago.bind(null, pedido.id),
    desmarcarNaoPago: parcela
      ? desmarcarParcelaNaoPaga.bind(null, parcela)
      : desmarcarNaoPago.bind(null, pedido.id),
    parcelas: salvarParcelas.bind(null, pedido.id),
    desfazerParcelas: desfazerParcelas.bind(null, pedido.id),
  };
}

/** "AAAA-MM-DD" em UTC — é o que o input `date` espera, e a coluna não tem hora. */
function iso(data: Date | null): string | null {
  return data ? data.toISOString().slice(0, 10) : null;
}

/**
 * Achata o pedido no que a linha precisa, já formatado — e já pela visão de
 * quem está olhando.
 *
 * O corte acontece AQUI, montando as props, e não dentro do componente: o que
 * não é colocado neste objeto não entra no payload que o navegador do preposto
 * recebe. Esconder com `if` na tela deixaria o número viajando.
 */
function paraLinha(
  pedido: PedidoDaComissao,
  ehAdmin: boolean,
  cores: Map<string, string>,
  tela: { mes: string; hoje: string },
  lugar: LinhaPedido["lugar"],
  pagaOCliente: boolean,
): LinhaPedido {
  /*
   * O cancelado vale ZERO aqui, e não o que valeria se tivesse ido em frente.
   *
   * Ele está na lista para ser visto, não para ser contado — e uma linha
   * exibindo "R$ 1.420,00 previsto" ao lado de um total que não a inclui faria
   * a página parecer que erra a conta. Também não se acerta um pedido
   * cancelado: não há o que a indústria pague.
   */
  const cancelado = pedido.status === "CANCELADO";

  const percentual = percentualDoPedido(pedido);
  const percentualPreposto = percentualPrepostoDoPedido(pedido);
  const acerto = acertoDoPedido(pedido);

  const previsto = ratearComissao(pedido.subtotalSemIpi.toString(), percentual, percentualPreposto);
  const recebido = acerto ? ratearComissao(acerto.base, acerto.percentual, percentualPreposto) : null;

  const preposto = prepostoDoPedido(pedido);

  const fatias = (r: ReturnType<typeof ratearComissao> | null) =>
    r && ehAdmin && preposto
      ? { preposto: r.doPreposto.toNumber(), escritorio: r.doEscritorio.toNumber() }
      : null;

  return {
    id: pedido.id,
    numero: pedido.numero,
    status: pedido.status,
    motivoCancelamento: cancelado ? (pedido.motivoCancelamento ?? "") : "",
    apelidoCliente: pedido.cliente.apelido,
    prazoEntrega: iso(pedido.prazoEntrega),
    entregueEm: iso(pedido.entregueEm),
    base: pedido.subtotalSemIpi.toString(),
    // O percentual da indústria é conta do escritório com a indústria.
    percentual: ehAdmin && !cancelado ? percentual : "",
    previsto: cancelado ? 0 : (ehAdmin ? previsto.total : previsto.doPreposto).toNumber(),
    // Sempre com duas casas: o campo de dinheiro lê os dígitos como centavos.
    valorRecebido: pedido.valorRecebido
      ? escreverNumeroBr(pedido.valorRecebido.toString(), 2, 2)
      : "",
    percentualRecebido: pedido.comissaoPercentualRecebido
      ? escreverNumeroBr(pedido.comissaoPercentualRecebido.toString())
      : "",
    parcela: pedido.parcela
      ? {
          numero: pedido.parcela.numero,
          total: pedido.parcela.total,
          vencimento: iso(pedido.parcela.vencimento)!,
          recebimento: pedido.parcela.recebimento,
        }
      : null,
    venda: pedido.vendaDoPedido.toString(),
    prazoPagamento: pedido.prazoPagamento,
    // Os dias das parcelas contam da entrega prevista, como no SICOV; o pedido
    // sem prazo marcado conta do envio, que é o que decide o mês dele também.
    dataBaseParcelas: iso(pedido.prazoEntrega ?? pedido.enviadoEm ?? pedido.criadoEm)!,
    // Vazio: a indústria paga no mês do vencimento (ou da entrega).
    fechamento: String(pedido.diaFechamentoComissao ?? ""),
    // A data que decide o mês do pedido inteiro, como em `expandirParcelas`.
    dataCompetencia: iso(pedido.prazoEntrega ?? pedido.criadoEm)!,
    parcelasAtuais: pedido.parcelasDoPedido.map((p) => ({
      vencimento: iso(p.vencimento)!,
      valor: escreverNumeroBr(p.base.toString(), 2, 2),
    })),
    // O mês de cada uma é o da lista em que ela aparece: a mesma conta de
    // `expandirParcelas` (vencimento, fechamento e adiamento).
    parcelasAcertadas: pedido.parcelasDoPedido
      .filter((p) => p.valorRecebido !== null)
      .map((p) => ({
        numero: p.numero,
        mes: competenciaDoItem(
          mesDoRecebimento(iso(p.vencimento)!, pedido.diaFechamentoComissao),
          p.comissaoAdiadaPara,
        ),
      })),
    podeParcelar: ehAdmin && !cancelado && !pedido.parcela && !acerto,
    // Só o acerto impede: a linha diz isso em vez de esconder o link calada.
    parcelarExigeDesfazerAcerto: ehAdmin && !cancelado && !pedido.parcela && acerto !== null,
    recebido: cancelado
      ? null
      : recebido
        ? (ehAdmin ? recebido.total : recebido.doPreposto).toNumber()
        : null,
    preposto: ehAdmin ? (preposto?.nome ?? null) : null,
    corPreposto: ehAdmin && preposto ? (cores.get(preposto.id) ?? null) : null,
    // Para o editor de parcelas mostrar quanto de cada uma é do preposto.
    percentualPreposto: ehAdmin && !cancelado ? percentualPreposto : null,
    rateio: cancelado ? null : fatias(previsto),
    rateioRecebido: cancelado ? null : fatias(recebido),
    // Quem recebe da indústria é o escritório; é ele que lança o acerto.
    podeAcertar: ehAdmin && !cancelado,
    pagaOCliente,
    atraso: {
      naoPaga: !cancelado && pedido.comissaoNaoPaga,
      // O mês para o qual foi adiado é o mês em que conta, quando não é o dela.
      para: pedido.competencia !== pedido.competenciaNatural ? pedido.competencia : null,
    },
    mesNatural: pedido.competenciaNatural,
    mesDaTela: tela.mes,
    hoje: tela.hoje,
    lugar,
    // Só na lista de pendentes, que mistura as indústrias numa tabela só.
    industria: lugar === "pendente" ? pedido.fornecedor.nome : null,
    nomeIndustria: pedido.fornecedor.nome,
  };
}

/** A linha de um item no extrato do preposto: a fatia dele no previsto e no acertado. */
function itemDoExtrato(item: PedidoDaComissao) {
  const percentualPreposto = percentualPrepostoDoPedido(item);
  const acerto = acertoDoPedido(item);

  return {
    chave: `${item.id}:${item.parcela?.id ?? ""}`,
    pedidoId: item.id,
    numero: item.numero,
    parcela: item.parcela ? `${item.parcela.numero}/${item.parcela.total}` : null,
    cliente: item.cliente.apelido,
    industria: item.fornecedor.nome,
    previsto: ratearComissao(
      item.subtotalSemIpi.toString(),
      percentualDoPedido(item),
      percentualPreposto,
    ).doPreposto.toNumber(),
    recebido: acerto
      ? ratearComissao(acerto.base, acerto.percentual, percentualPreposto).doPreposto.toNumber()
      : null,
  };
}

/**
 * Os números de um preposto no mês, já pela visão de quem olha.
 *
 * O botão de excluir pagamento só é montado para o administrador — como em
 * `paraLinha`, o que não entra nas props não chega ao navegador do preposto.
 *
 * `repassesDele` são TODOS os pagamentos do preposto: os deste mês viram a
 * lista de pagamentos, e os dos meses anteriores explicam de onde vem o saldo
 * que ficou ("setembro: liberados R$ 1.000, pagos R$ 800").
 */
function montarRepasse(
  nome: string,
  cor: string | null,
  itens: PedidoDaComissao[],
  saldo: SaldoComPedidos | undefined,
  repassesDele: RepasseLancado[],
  competencia: string,
  ehAdmin: boolean,
): DadosRepasse {
  const resumo = resumirComissao(itens);
  const pagamentosDo = (mes: string) => repassesDele.filter((r) => r.competencia === mes);

  return {
    nome,
    cor,
    pedidos: contarPedidos(itens),
    previsto: resumo.previstoDoPreposto.toNumber(),
    devido: saldo?.devido.toNumber() ?? 0,
    pago: saldo?.pago.toNumber() ?? 0,
    anterior: saldo?.anterior.toNumber() ?? 0,
    aRepassar: saldo?.aRepassar.toNumber() ?? 0,
    extrato: itens.map(itemDoExtrato),
    pagamentos: pagamentosDo(competencia).map((p) => ({
      id: p.id,
      pagoEm: iso(p.pagoEm)!,
      valor: Number(p.valor.toString()),
      observacao: p.observacao,
      excluir: ehAdmin ? excluirRepasse.bind(null, p.id) : null,
    })),
    /*
     * De onde vem o saldo de meses anteriores: cada mês em que sobrou ou
     * faltou, com os pedidos liberados nele (os que a indústria pagou) e os
     * pagamentos lançados para ele. Sem botão de excluir: o pagamento de outro
     * mês se corrige no mês dele.
     */
    anteriores: (saldo?.meses ?? []).map((m) => ({
      mes: m.mes,
      nome: nomeDaCompetencia(m.mes),
      liberado: m.devido.toNumber(),
      pago: m.pago.toNumber(),
      ficou: m.ficou.toNumber(),
      pedidos: (saldo?.itensPorMes.get(m.mes) ?? [])
        .filter((item) => acertoDoPedido(item) !== null)
        .sort((a, b) => a.numero - b.numero || (a.parcela?.numero ?? 0) - (b.parcela?.numero ?? 0))
        .map(itemDoExtrato),
      pagamentos: pagamentosDo(m.mes).map((p) => ({
        id: p.id,
        pagoEm: iso(p.pagoEm)!,
        valor: Number(p.valor.toString()),
        observacao: p.observacao,
        excluir: null,
      })),
    })),
  };
}
