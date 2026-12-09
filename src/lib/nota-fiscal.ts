/**
 * A nota fiscal de serviço (NFS-e) da comissão — as regras, sem banco nem rede.
 *
 * O escritório de representação fatura para cada indústria a comissão que ela
 * pagou no mês: uma nota por indústria por mês, com a soma do recebido. Quem
 * transmite é o Nuvem Fiscal (`lib/nuvem-fiscal.ts`); aqui se monta o que vai
 * dentro da nota (a DPS, "declaração de prestação de serviço", no padrão
 * nacional) e se decide o que a tela sugere.
 *
 * Módulo puro, testável sem servidor.
 */

import Decimal from "decimal.js";

import { nomeDaCompetencia } from "./adiamento";
import { documentoSemPontuacao } from "./documento";

export type RegimeFiscal = "MEI" | "SIMPLES" | "OUTRO";
export type StatusNotaFiscal = "PROCESSANDO" | "AUTORIZADA" | "RECUSADA" | "CANCELADA";

/** O nome de cada regime, como a pessoa o conhece. */
export const REGIMES: Record<RegimeFiscal, string> = {
  SIMPLES: "Simples Nacional (ME ou EPP)",
  MEI: "MEI — microempreendedor individual",
  OUTRO: "Lucro presumido ou real (fora do Simples)",
};

/** Representação comercial: item 10.09 da LC 116, no código de 6 dígitos do padrão nacional. */
export const CODIGO_SERVICO_PADRAO = "100901";

/**
 * O regime nos códigos da nota: `opSimpNac` 1 (não optante), 2 (MEI) ou 3
 * (ME/EPP). O ME/EPP diz ainda que o ISS é apurado dentro do Simples
 * (`regApTribSN` 1) — o caso de quem não estourou o sublimite, que é o do
 * escritório de representação pequeno.
 */
export function regimeTributario(regime: RegimeFiscal): { opSimpNac: 1 | 2 | 3; regApTribSN?: 1 } {
  if (regime === "MEI") return { opSimpNac: 2 };
  if (regime === "SIMPLES") return { opSimpNac: 3, regApTribSN: 1 };
  return { opSimpNac: 1 };
}

export interface EmitenteDaNota {
  /** Com ou sem pontuação. */
  cnpj: string;
  codigoServico: string;
  /** Em %, como "2,5" vira 2.5. Nulo: a prefeitura informa. */
  aliquotaIss: Decimal.Value | null;
}

/** A indústria, tomadora do serviço — os campos do cadastro dela. */
export interface TomadorDaNota {
  razaoSocial: string | null;
  cnpj: string | null;
  email: string | null;
  cep: string | null;
  endereco: string | null;
  numero: string | null;
  complemento: string | null;
  bairro: string | null;
}

/** Uma falta no cadastro da indústria: o campo e a frase que diz como resolver. */
export interface FaltaNoTomador {
  campo: keyof TomadorDaNota;
  frase: string;
}

/**
 * O que falta no cadastro da indústria para a nota sair.
 *
 * A prefeitura recusa nota sem o CNPJ e a razão social de quem toma o serviço,
 * e o padrão nacional pede o endereço com o município — que sai do CEP. Dito
 * antes do envio, com o nome do campo da ficha, em vez de virar recusa da
 * prefeitura em código.
 */
export function faltasDoTomador(tomador: TomadorDaNota): FaltaNoTomador[] {
  const faltas: FaltaNoTomador[] = [];
  const documento = documentoSemPontuacao(tomador.cnpj ?? "");

  if (!tomador.razaoSocial?.trim()) faltas.push({ campo: "razaoSocial", frase: "a razão social" });
  if (documento.length !== 14 && documento.length !== 11) faltas.push({ campo: "cnpj", frase: "o CNPJ" });
  if ((tomador.cep ?? "").replace(/\D/g, "").length !== 8) faltas.push({ campo: "cep", frase: "o CEP" });
  if (!tomador.endereco?.trim()) faltas.push({ campo: "endereco", frase: "o logradouro" });
  if (!tomador.numero?.trim()) faltas.push({ campo: "numero", frase: "o número do endereço" });
  if (!tomador.bairro?.trim()) faltas.push({ campo: "bairro", frase: "o bairro" });

  return faltas;
}

/** "a razão social, o CEP e o bairro". */
export function listarFaltas(faltas: FaltaNoTomador[]): string {
  const frases = faltas.map((f) => f.frase);
  if (frases.length <= 1) return frases.join("");
  return `${frases.slice(0, -1).join(", ")} e ${frases.at(-1)}`;
}

/**
 * O valor que o formulário da nota já traz: o que a indústria pagou no mês,
 * menos o que já saiu em nota neste mês. A segunda nota do mês (a indústria
 * que paga em duas vezes) vem com a diferença; a recusada e a cancelada não
 * contam, porque não faturaram nada. Nunca abaixo de zero.
 */
export function valorSugerido(
  recebido: Decimal.Value,
  notasDoMes: { status: StatusNotaFiscal; valor: Decimal.Value }[],
): Decimal {
  const emitido = notasDoMes
    .filter((nota) => nota.status === "AUTORIZADA" || nota.status === "PROCESSANDO")
    .reduce((soma, nota) => soma.plus(nota.valor), new Decimal(0));
  return Decimal.max(new Decimal(recebido).minus(emitido), 0).toDecimalPlaces(2);
}

/** "2253, 2254 e 2260", sem repetir o pedido parcelado. */
function listarNumeros(numeros: number[]): string {
  const unicos = [...new Set(numeros)].sort((a, b) => a - b).map(String);
  if (unicos.length <= 1) return unicos.join("");
  return `${unicos.slice(0, -1).join(", ")} e ${unicos.at(-1)}`;
}

/**
 * A descrição que a nota traz, editável antes de emitir:
 * "Comissão sobre vendas de novembro de 2026 — pedidos 2253, 2254 e 2260."
 */
export function descricaoSugerida(competencia: string, numerosDosPedidos: number[]): string {
  const base = `Comissão sobre vendas de ${nomeDaCompetencia(competencia)}`;
  if (numerosDosPedidos.length === 0) return `${base}.`;
  const rotulo = new Set(numerosDosPedidos).size === 1 ? "pedido" : "pedidos";
  return `${base} — ${rotulo} ${listarNumeros(numerosDosPedidos)}.`;
}

/** O tamanho que o padrão nacional aceita na descrição do serviço. */
export const DESCRICAO_MAXIMA = 2000;

export interface NotaAMontar {
  valor: Decimal.Value;
  descricao: string;
  /** "AAAA-MM". */
  competencia: string;
  emitidaEm: Date;
}

/**
 * O `infDPS` que vai ao Nuvem Fiscal (`POST /nfse/dps`).
 *
 * O prestador vai só pelo CNPJ: o endereço, a inscrição municipal e o regime
 * estão no cadastro da empresa lá (`salvarEmpresa`/`configurarNfse`), e o
 * Nuvem Fiscal os põe na nota.
 *
 * A data de competência é o PRIMEIRO dia do mês: a nota da comissão de
 * novembro pode ser emitida no meio de novembro, e uma competência depois da
 * emissão é recusada.
 *
 * O ISS não é retido pela indústria (`tpRetISSQN` 1) — o comum na
 * representação. E a nota não informa estimativa de tributos (`indTotTrib` 0),
 * que a lei dispensa.
 */
export function montarDps(
  emitente: EmitenteDaNota,
  tomador: TomadorDaNota & { municipioIbge: string },
  nota: NotaAMontar,
) {
  const documento = documentoSemPontuacao(tomador.cnpj ?? "");
  const aliquota = emitente.aliquotaIss === null ? null : new Decimal(emitente.aliquotaIss);

  return {
    dhEmi: nota.emitidaEm.toISOString(),
    dCompet: `${nota.competencia}-01`,
    prest: { CNPJ: documentoSemPontuacao(emitente.cnpj) },
    toma: {
      ...(documento.length === 11 ? { CPF: documento } : { CNPJ: documento }),
      xNome: tomador.razaoSocial?.trim() ?? "",
      end: {
        endNac: { cMun: tomador.municipioIbge, CEP: (tomador.cep ?? "").replace(/\D/g, "") },
        xLgr: tomador.endereco?.trim() ?? "",
        nro: tomador.numero?.trim() ?? "",
        ...(tomador.complemento?.trim() && { xCpl: tomador.complemento.trim() }),
        xBairro: tomador.bairro?.trim() ?? "",
      },
      ...(tomador.email?.trim() && { email: tomador.email.trim() }),
    },
    serv: {
      cServ: {
        cTribNac: emitente.codigoServico,
        xDescServ: nota.descricao.trim().slice(0, DESCRICAO_MAXIMA),
      },
    },
    valores: {
      vServPrest: { vServ: new Decimal(nota.valor).toDecimalPlaces(2).toNumber() },
      trib: {
        tribMun: {
          tribISSQN: 1,
          tpRetISSQN: 1,
          ...(aliquota && { pAliq: aliquota.toDecimalPlaces(2).toNumber() }),
        },
        totTrib: { indTotTrib: 0 },
      },
    },
  };
}

/** A situação do Nuvem Fiscal na nossa: "negada" e "erro" são a mesma recusa para quem usa. */
export function statusDoProvedor(
  situacao: "processando" | "autorizada" | "negada" | "cancelada" | "substituida" | "erro",
): StatusNotaFiscal {
  switch (situacao) {
    case "processando":
      return "PROCESSANDO";
    case "autorizada":
      return "AUTORIZADA";
    case "cancelada":
    case "substituida":
      return "CANCELADA";
    default:
      return "RECUSADA";
  }
}

/**
 * O motivo da recusa, a partir das mensagens da prefeitura: "E0014 — DPS já
 * informada. Corrija: …". Várias viram uma por linha.
 */
export function motivoDasMensagens(
  mensagens: { codigo?: string; descricao?: string; correcao?: string }[] | undefined,
): string | null {
  const linhas = (mensagens ?? [])
    .map((m) => {
      const texto = [m.codigo, m.descricao].filter((parte) => parte?.trim()).join(" — ");
      return m.correcao?.trim() ? `${texto}. ${m.correcao.trim()}` : texto;
    })
    .filter(Boolean);
  return linhas.length ? linhas.join("\n") : null;
}

/** Os motivos de cancelamento do padrão nacional, como a tela os oferece. */
export const MOTIVOS_DE_CANCELAMENTO = {
  "1": "Erro na emissão",
  "2": "Serviço não prestado",
  "9": "Outro motivo",
} as const;

export type CodigoDeCancelamento = keyof typeof MOTIVOS_DE_CANCELAMENTO;

/** O padrão nacional pede a justificativa do cancelamento com 15 a 255 caracteres. */
export const JUSTIFICATIVA_MINIMA = 15;
export const JUSTIFICATIVA_MAXIMA = 255;
