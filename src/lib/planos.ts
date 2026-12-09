/**
 * Os planos que o RepPlast vende — fonte única.
 *
 * Os cartões da tela de entrada, os do cadastro e o valor que vai para o
 * Asaas leem todos daqui. Preço escrito em dois lugares acaba divergindo, e o
 * que divergiria seria a cobrança contra o que a pessoa viu ao assinar.
 *
 * "Solo" e "Max" são só nomes de vitrine: no banco continuam `PADRAO` e `PLUS`,
 * que o sistema inteiro já usa para decidir se existem telas de preposto.
 *
 * O "Fornecedor" (`FORNECEDOR`) é de outro público: a empresa que vende a
 * própria produção com uma equipe de vendedores. Por dentro é o Max com três
 * diferenças — os vendedores também cadastram cliente e produto, o escritório
 * tem UMA indústria só (ele mesmo), e a comissão é um percentual da venda.
 *
 * Módulo puro — sem banco, sem `server-only` —, porque a tela de entrada é
 * desenhada no servidor e os cartões animados rodam no navegador.
 */

import Decimal from "decimal.js";

export type CodigoPlano = "PADRAO" | "PLUS" | "FORNECEDOR";

export interface Plano {
  codigo: CodigoPlano;
  /** Como o plano aparece na URL do cadastro: `/comecar?plano=solo`. */
  slug: "solo" | "max" | "fornecedor";
  nome: string;
  /** Uma linha: para quem é. */
  publico: string;
  precoMensal: Decimal;
  /** Prepostos que a mensalidade já cobre. */
  prepostosInclusos: number;
  /** Mensalidade de cada preposto além dos inclusos. `null`: o plano não tem preposto. */
  precoPrepostoExtra: Decimal | null;
  /**
   * O preço é por pessoa — o administrador e cada vendedor pagam o mesmo.
   * É o `precoMensal` (o administrador) mais o `precoPrepostoExtra` de cada
   * vendedor, sem nenhum incluso: a conta de `valorMensal` já dá isso, e o
   * campo existe só para a vitrine dizer "por pessoa".
   */
  porPessoa: boolean;
  destaques: string[];
  /** O cartão que ganha o realce e o selo "Para começar". */
  recomendado: boolean;
}

/**
 * O suporte vale para os dois planos, e tem nome próprio porque o resumo do
 * cadastro (`/comecar`) mostra só os primeiros destaques — e este não pode
 * ficar de fora do corte.
 */
export const DESTAQUE_SUPORTE = "Suporte por WhatsApp e e-mail";

export const PLANOS: Record<CodigoPlano, Plano> = {
  PADRAO: {
    codigo: "PADRAO",
    slug: "solo",
    nome: "Solo",
    publico: "Para o representante que vende sozinho.",
    precoMensal: new Decimal("79"),
    prepostosInclusos: 0,
    precoPrepostoExtra: null,
    porPessoa: false,
    destaques: [
      "Pedidos e orçamentos ilimitados",
      "Preço calculado pelas medidas do saco",
      "PDF no formato de cada indústria",
      "Comissões, parcelas e metas",
      "Agenda, painel e gráficos",
      "Envio por e-mail direto do sistema",
      DESTAQUE_SUPORTE,
    ],
    recomendado: true,
  },
  PLUS: {
    codigo: "PLUS",
    slug: "max",
    nome: "Max",
    publico: "Para o escritório que tem prepostos vendendo.",
    precoMensal: new Decimal("189"),
    prepostosInclusos: 3,
    precoPrepostoExtra: new Decimal("49"),
    porPessoa: false,
    destaques: [
      "Tudo do Solo",
      "3 prepostos inclusos",
      "Cada preposto vê só a carteira dele",
      "Rateio da comissão e repasse ao preposto",
      "Gráficos por preposto",
      "Indústrias liberadas preposto a preposto",
      DESTAQUE_SUPORTE,
    ],
    recomendado: false,
  },
  FORNECEDOR: {
    codigo: "FORNECEDOR",
    slug: "fornecedor",
    nome: "Fornecedor",
    publico: "Para a indústria que vende com a própria equipe.",
    precoMensal: new Decimal("79"),
    prepostosInclusos: 0,
    precoPrepostoExtra: new Decimal("79"),
    porPessoa: true,
    destaques: [
      "Cada vendedor com o próprio acesso",
      "Vendedores cadastram clientes e produtos",
      "Cada vendedor vê só os pedidos dele",
      "Numeração única de pedidos",
      "Comissão do vendedor e pagamento",
      "Gráficos por vendedor",
      DESTAQUE_SUPORTE,
    ],
    recomendado: false,
  },
};

/** Na ordem dos cartões: do menor para o maior. */
export const LISTA_PLANOS: Plano[] = [PLANOS.PADRAO, PLANOS.PLUS, PLANOS.FORNECEDOR];

/** O plano pelo `?plano=` da URL, ou `null` quando o texto não é de nenhum. */
export function planoDaUrl(slug: string | null | undefined): Plano | null {
  return LISTA_PLANOS.find((plano) => plano.slug === slug) ?? null;
}

/**
 * Prepostos cobrados à parte: os ativos que passam dos inclusos.
 *
 * No Solo é sempre zero — ali não existe preposto, e a conta não deve inventar
 * cobrança por um que tenha sobrado de quando o escritório era Max.
 */
export function prepostosExtras(codigo: CodigoPlano, prepostosAtivos: number): number {
  const plano = PLANOS[codigo];
  if (plano.precoPrepostoExtra === null) return 0;

  return Math.max(0, prepostosAtivos - plano.prepostosInclusos);
}

/**
 * Mensalidade do escritório: o plano mais os prepostos além dos inclusos.
 *
 * No Fornecedor dá R$ 79 vezes o número de pessoas: o administrador é o
 * `precoMensal`, e cada vendedor ativo é um `precoPrepostoExtra`.
 */
export function valorMensal(codigo: CodigoPlano, prepostosAtivos = 0): Decimal {
  const plano = PLANOS[codigo];
  const extras = prepostosExtras(codigo, prepostosAtivos);

  return plano.precoMensal.plus(
    (plano.precoPrepostoExtra ?? new Decimal(0)).times(extras),
  );
}

/** O plano tem equipe: usuários além do administrador, cada um com a carteira dele. */
export function temEquipe(codigo: CodigoPlano): boolean {
  return codigo === "PLUS" || codigo === "FORNECEDOR";
}

/** O escritório é a própria indústria, com uma equipe de vendedores. */
export function ehPlanoFornecedor(codigo: CodigoPlano): boolean {
  return codigo === "FORNECEDOR";
}

/**
 * A "comissão" da indústria no plano Fornecedor: a venda inteira.
 *
 * Não há indústria pagando comissão — o escritório É a indústria. Com o
 * pedido em 100%, a conta que o Max já faz dá exatamente a regra deste plano:
 * o total é o valor dos produtos, o vendedor leva a fatia dele
 * (`comissaoPercentualPreposto`, que aqui é um percentual da venda) e o
 * fornecedor fica com o resto (`ratearComissao`, em `comissao.ts`).
 */
export const COMISSAO_NO_PLANO_FORNECEDOR = 100;

/**
 * Como a equipe se chama nas telas. No Max são os prepostos do escritório; no
 * Fornecedor, os vendedores da empresa — o papel no banco é o mesmo
 * (`REPRESENTANTE`).
 */
export interface NomesDaEquipe {
  /** "preposto" | "vendedor" */
  um: string;
  /** "prepostos" | "vendedores" */
  varios: string;
  /** "Preposto" | "Vendedor" */
  Um: string;
  /** "Prepostos" | "Vendedores" */
  Varios: string;
  /** Quem administra: "escritório" | "fornecedor". */
  casa: string;
}

export function nomesDaEquipe(codigo: CodigoPlano): NomesDaEquipe {
  return ehPlanoFornecedor(codigo)
    ? { um: "vendedor", varios: "vendedores", Um: "Vendedor", Varios: "Vendedores", casa: "fornecedor" }
    : { um: "preposto", varios: "prepostos", Um: "Preposto", Varios: "Prepostos", casa: "escritório" };
}
