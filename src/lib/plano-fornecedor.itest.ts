/**
 * Teste de integração do plano Fornecedor.
 *
 * O que se protege, no banco (RLS e triggers), num escritório Fornecedor:
 *   - o vendedor cadastra cliente e produto, e só mexe no que é dele;
 *   - um vendedor não enxerga o cliente nem o pedido do outro, e o dono vê tudo;
 *   - a indústria é uma só: nem uma segunda, nem excluir a que existe;
 *   - a numeração dos pedidos é uma só para todos;
 *   - o acerto e o pagamento do vendedor continuam só do dono;
 *   - nada disso vale para o Max: lá o preposto continua sem cadastrar.
 *
 * Rode com:  npx vitest run --config vitest.integration.config.mts plano-fornecedor
 */

import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { nomeDeTeste } from "../../test/nome-de-teste";
import { ratearComissao } from "./comissao";
import { dbAdministrativo, dbParaOrganizacao } from "./db";
import { COMISSAO_NO_PLANO_FORNECEDOR, valorMensal } from "./planos";

const admin = dbAdministrativo();

let org = "";
let orgMax = "";
let industria = "";
let donoId = "";
let anaId = "";
let brunoId = "";
let prepostoMaxId = "";

const comoDono = () => dbParaOrganizacao(org, { usuarioId: donoId, papel: "ADMIN" });
const comoAna = () => dbParaOrganizacao(org, { usuarioId: anaId, papel: "REPRESENTANTE" });
const comoBruno = () => dbParaOrganizacao(org, { usuarioId: brunoId, papel: "REPRESENTANTE" });

beforeAll(async () => {
  // Como o cadastro faz: a empresa e a indústria dela nascem juntas, com 100%.
  const empresa = await admin.organizacao.create({
    data: {
      nome: nomeDeTeste("Plásticos Fornecedor"),
      plano: "FORNECEDOR",
      fornecedores: {
        create: { nome: "Plásticos Fornecedor", comissaoPercentual: COMISSAO_NO_PLANO_FORNECEDOR },
      },
    },
    include: { fornecedores: true },
  });
  org = empresa.id;
  industria = empresa.fornecedores[0].id;

  const usuario = (organizacaoId: string, nome: string, papel: "ADMIN" | "REPRESENTANTE") =>
    admin.usuario.create({
      data: {
        organizacaoId,
        nome,
        email: `${nome}-${organizacaoId}@teste.local`,
        senhaHash: "x",
        papel,
        ...(papel === "REPRESENTANTE" && { comissaoPercentualPadrao: "5" }),
      },
    });

  const [dono, ana, bruno] = await Promise.all([
    usuario(org, "Dono", "ADMIN"),
    usuario(org, "Ana", "REPRESENTANTE"),
    usuario(org, "Bruno", "REPRESENTANTE"),
  ]);
  donoId = dono.id;
  anaId = ana.id;
  brunoId = bruno.id;

  // A inscrição do vendedor marca a indústria única para ele (`gravarIndustrias`).
  await admin.fornecedorPreposto.createMany({
    data: [
      { fornecedorId: industria, usuarioId: anaId },
      { fornecedorId: industria, usuarioId: brunoId },
    ],
  });

  orgMax = (await admin.organizacao.create({ data: { nome: nomeDeTeste("Escritório Max"), plano: "PLUS" } })).id;
  prepostoMaxId = (await usuario(orgMax, "Preposto", "REPRESENTANTE")).id;
});

afterAll(async () => {
  await admin.organizacao.deleteMany({ where: { id: { in: [org, orgMax].filter(Boolean) } } });
});

/**
 * Cadastra o cliente como `clientes/acoes.ts` faz: o cliente e, quando quem
 * cadastra é vendedor, o vínculo dele. O dono não atende — ele vê tudo.
 */
async function cadastrarCliente(db: ReturnType<typeof comoAna>, usuarioId: string, apelido: string) {
  const id = randomUUID();
  await db.cliente.createMany({
    data: [{ id, organizacaoId: org, criadoPorId: usuarioId, apelido, razaoSocial: `${apelido} LTDA` }],
  });
  if (usuarioId !== donoId) await db.clientePreposto.createMany({ data: [{ clienteId: id, usuarioId }] });
  return id;
}

/** Lança o pedido como `pedidos/acoes.ts` faz: o contador da indústria, e o pedido com o número. */
async function lancarPedido(db: ReturnType<typeof comoAna>, usuarioId: string, clienteId: string) {
  const contador = await db.fornecedor.update({
    where: { id: industria },
    data: { proximoNumeroPedido: { increment: 1 } },
    select: { proximoNumeroPedido: true },
  });
  return db.pedido.create({
    data: {
      organizacaoId: org,
      clienteId,
      fornecedorId: industria,
      numero: contador.proximoNumeroPedido - 1,
      comissaoPercentual: COMISSAO_NO_PLANO_FORNECEDOR,
      criadoPorId: usuarioId,
      representanteId: usuarioId,
      comissaoPercentualPreposto: "5",
    },
  });
}

describe("o vendedor e os clientes", () => {
  it("o vendedor cadastra cliente e fica atendendo ele", async () => {
    const id = await cadastrarCliente(comoAna(), anaId, "DA ANA");

    const visto = await comoAna().cliente.findUnique({ where: { id }, include: { prepostos: true } });
    expect(visto?.apelido).toBe("DA ANA");
    expect(visto?.prepostos.map((p) => p.usuarioId)).toEqual([anaId]);
  });

  it("um vendedor não vê o cliente do outro; o dono vê os dois", async () => {
    const daAna = await cadastrarCliente(comoAna(), anaId, "SO DA ANA");
    const doBruno = await cadastrarCliente(comoBruno(), brunoId, "SO DO BRUNO");

    expect(await comoBruno().cliente.findUnique({ where: { id: daAna } })).toBeNull();
    expect(await comoAna().cliente.findUnique({ where: { id: doBruno } })).toBeNull();

    const doDono = await comoDono().cliente.findMany({ where: { id: { in: [daAna, doBruno] } } });
    expect(doDono).toHaveLength(2);
  });

  it("o vendedor não se vincula ao cliente do outro, nem vincula o outro ao dele", async () => {
    const daAna = await cadastrarCliente(comoAna(), anaId, "VINCULO ANA");

    await expect(
      comoBruno().clientePreposto.create({ data: { clienteId: daAna, usuarioId: brunoId } }),
    ).rejects.toThrow();
    await expect(
      comoAna().clientePreposto.create({ data: { clienteId: daAna, usuarioId: brunoId } }),
    ).rejects.toThrow();
  });

  it("o vendedor altera o cliente dele, e o outro não", async () => {
    const daAna = await cadastrarCliente(comoAna(), anaId, "ALTERA ANA");

    expect((await comoBruno().cliente.updateMany({ where: { id: daAna }, data: { apelido: "X" } })).count).toBe(0);
    expect(
      (await comoAna().cliente.updateMany({ where: { id: daAna }, data: { apelido: "ALTERADO" } })).count,
    ).toBe(1);
  });

  it("exclui só o cliente que cadastrou — não o do dono que ele atende", async () => {
    const daAna = await cadastrarCliente(comoAna(), anaId, "EXCLUI ANA");
    expect((await comoAna().cliente.deleteMany({ where: { id: daAna } })).count).toBe(1);

    const doDono = await cadastrarCliente(comoDono(), donoId, "DO DONO");
    await comoDono().clientePreposto.create({ data: { clienteId: doDono, usuarioId: anaId } });
    expect(await comoAna().cliente.findUnique({ where: { id: doDono } })).not.toBeNull();
    expect((await comoAna().cliente.deleteMany({ where: { id: doDono } })).count).toBe(0);
  });

  it("tirado da carteira pelo dono, o vendedor perde também a autoria do cliente", async () => {
    const daAna = await cadastrarCliente(comoAna(), anaId, "SAI DA CARTEIRA");

    await comoDono().clientePreposto.deleteMany({ where: { clienteId: daAna, usuarioId: anaId } });

    expect((await admin.cliente.findUniqueOrThrow({ where: { id: daAna } })).criadoPorId).toBeNull();
    expect(await comoAna().cliente.findUnique({ where: { id: daAna } })).toBeNull();
  });
});

describe("o vendedor e os produtos", () => {
  const produto = (criadoPorId: string | null, descricao: string) => ({
    organizacaoId: org,
    fornecedorId: industria,
    familia: "STRETCH" as const,
    descricao,
    precoKg: "10",
    criadoPorId,
  });

  it("o vendedor cadastra produto e só ele (ou o dono) o altera e exclui", async () => {
    const meu = await comoAna().produto.create({ data: produto(anaId, "da Ana") });

    // O de prateleira aparece para o outro vendedor, mas não é dele para mexer.
    expect(await comoBruno().produto.findUnique({ where: { id: meu.id } })).not.toBeNull();
    expect((await comoBruno().produto.updateMany({ where: { id: meu.id }, data: { precoKg: "1" } })).count).toBe(0);
    expect((await comoBruno().produto.deleteMany({ where: { id: meu.id } })).count).toBe(0);

    expect((await comoAna().produto.updateMany({ where: { id: meu.id }, data: { precoKg: "11" } })).count).toBe(1);
    expect((await comoDono().produto.updateMany({ where: { id: meu.id }, data: { precoKg: "12" } })).count).toBe(1);
    expect((await comoAna().produto.deleteMany({ where: { id: meu.id } })).count).toBe(1);
  });

  it("não cadastra produto em nome do colega", async () => {
    await expect(comoAna().produto.create({ data: produto(brunoId, "em nome do Bruno") })).rejects.toThrow();
  });

  it("o produto sem autor (o catálogo de antes) é só do dono", async () => {
    const antigo = await admin.produto.create({ data: produto(null, "do catálogo") });

    expect((await comoAna().produto.updateMany({ where: { id: antigo.id }, data: { precoKg: "1" } })).count).toBe(0);
    expect((await comoDono().produto.updateMany({ where: { id: antigo.id }, data: { precoKg: "13" } })).count).toBe(1);
  });
});

describe("a indústria única", () => {
  it("não aceita uma segunda indústria, nem do dono", async () => {
    await expect(comoDono().fornecedor.create({ data: { organizacaoId: org, nome: "Outra" } })).rejects.toThrow();
  });

  it("não deixa excluir a indústria da empresa", async () => {
    await expect(comoDono().fornecedor.delete({ where: { id: industria } })).rejects.toThrow();
    expect(await admin.fornecedor.findUnique({ where: { id: industria } })).not.toBeNull();
  });

  it("trocar o nome da empresa troca o da indústria na mesma escrita", async () => {
    const nome = nomeDeTeste("Plásticos Renomeada");
    await comoDono().organizacao.update({
      where: { id: org },
      data: { nome, fornecedores: { updateMany: { where: {}, data: { nome } } } },
    });

    expect((await admin.fornecedor.findUniqueOrThrow({ where: { id: industria } })).nome).toBe(nome);
  });

  it("aceita vendedor no plano Fornecedor, e continua recusando preposto no Solo", async () => {
    const solo = await admin.organizacao.create({ data: { nome: nomeDeTeste("Escritório Solo") } });
    await expect(
      admin.usuario.create({
        data: {
          organizacaoId: solo.id,
          nome: "Indevido",
          email: `indevido-${solo.id}@teste.local`,
          senhaHash: "x",
          papel: "REPRESENTANTE",
        },
      }),
    ).rejects.toThrow();
    await admin.organizacao.delete({ where: { id: solo.id } });

    expect(await admin.usuario.count({ where: { organizacaoId: org, papel: "REPRESENTANTE" } })).toBe(2);
  });
});

describe("pedidos, numeração e comissão", () => {
  it("os vendedores pegam números seguidos do mesmo contador, e cada um vê só o seu", async () => {
    const clienteAna = await cadastrarCliente(comoAna(), anaId, "PEDIDO ANA");
    const clienteBruno = await cadastrarCliente(comoBruno(), brunoId, "PEDIDO BRUNO");

    const daAna = await lancarPedido(comoAna(), anaId, clienteAna);
    const doBruno = await lancarPedido(comoBruno(), brunoId, clienteBruno);
    expect(doBruno.numero).toBe(daAna.numero + 1);

    expect(await comoBruno().pedido.findUnique({ where: { id: daAna.id } })).toBeNull();
    expect(await comoAna().pedido.findUnique({ where: { id: doBruno.id } })).toBeNull();
    expect(await comoDono().pedido.count({ where: { id: { in: [daAna.id, doBruno.id] } } })).toBe(2);
  });

  it("os orçamentos também: um contador só, e cada um vê o seu", async () => {
    const proposta = async (db: ReturnType<typeof comoAna>, usuarioId: string) => {
      const contador = await db.organizacao.update({
        where: { id: org },
        data: { proximoNumeroOrcamento: { increment: 1 } },
        select: { proximoNumeroOrcamento: true },
      });
      return db.orcamento.create({
        data: {
          organizacaoId: org,
          fornecedorId: industria,
          numero: contador.proximoNumeroOrcamento - 1,
          criadoPorId: usuarioId,
          clienteAvulsoNome: "Avulso",
        },
      });
    };

    const daAna = await proposta(comoAna(), anaId);
    const doBruno = await proposta(comoBruno(), brunoId);
    expect(doBruno.numero).toBe(daAna.numero + 1);

    expect(await comoBruno().orcamento.findUnique({ where: { id: daAna.id } })).toBeNull();
    expect(await comoDono().orcamento.count({ where: { id: { in: [daAna.id, doBruno.id] } } })).toBe(2);
  });

  it("o vendedor não lança o acerto nem o próprio pagamento; o dono lança", async () => {
    const cliente = await cadastrarCliente(comoAna(), anaId, "ACERTO ANA");
    const pedido = await lancarPedido(comoAna(), anaId, cliente);

    await expect(
      comoAna().pedido.update({
        where: { id: pedido.id },
        data: { valorRecebido: "1000", comissaoPercentualRecebido: "100" },
      }),
    ).rejects.toThrow();
    await expect(
      comoAna().repassePreposto.create({
        data: { organizacaoId: org, prepostoId: anaId, competencia: "2026-12", valor: "50", pagoEm: new Date() },
      }),
    ).rejects.toThrow();

    await comoDono().pedido.update({
      where: { id: pedido.id },
      data: { valorRecebido: "1000", comissaoPercentualRecebido: "100" },
    });
    await comoDono().repassePreposto.create({
      data: { organizacaoId: org, prepostoId: anaId, competencia: "2026-12", valor: "50", pagoEm: new Date() },
    });
  });

  it("a venda de R$ 1.000 com vendedor a 5%: 50 para ele, 950 para a empresa", () => {
    const rateio = ratearComissao("1000", COMISSAO_NO_PLANO_FORNECEDOR, "5");
    expect(rateio.total.toFixed(2)).toBe("1000.00");
    expect(rateio.doPreposto.toFixed(2)).toBe("50.00");
    expect(rateio.doEscritorio.toFixed(2)).toBe("950.00");
  });

  it("cada vendedor soma R$ 79 na mensalidade", () => {
    expect(valorMensal("FORNECEDOR", 2).toFixed(2)).toBe("237.00");
    expect(valorMensal("FORNECEDOR", 3).minus(valorMensal("FORNECEDOR", 2)).toFixed(2)).toBe("79.00");
  });
});

describe("o Max continua como era", () => {
  it("o preposto do Max não cadastra cliente nem produto", async () => {
    const comoPreposto = dbParaOrganizacao(orgMax, { usuarioId: prepostoMaxId, papel: "REPRESENTANTE" });
    const industriaMax = await admin.fornecedor.create({ data: { organizacaoId: orgMax, nome: "IND MAX" } });
    await admin.fornecedorPreposto.create({ data: { fornecedorId: industriaMax.id, usuarioId: prepostoMaxId } });

    await expect(
      comoPreposto.cliente.createMany({
        data: [{ organizacaoId: orgMax, apelido: "NOVO", razaoSocial: "NOVO LTDA", criadoPorId: prepostoMaxId }],
      }),
    ).rejects.toThrow();
    await expect(
      comoPreposto.produto.create({
        data: {
          organizacaoId: orgMax,
          fornecedorId: industriaMax.id,
          familia: "STRETCH",
          descricao: "dele",
          precoKg: "10",
          criadoPorId: prepostoMaxId,
        },
      }),
    ).rejects.toThrow();
  });

  it("o Max aceita mais de uma indústria", async () => {
    const comoDonoMax = dbParaOrganizacao(orgMax, { usuarioId: randomUUID(), papel: "ADMIN" });
    await comoDonoMax.fornecedor.create({ data: { organizacaoId: orgMax, nome: "SEGUNDA" } });
    await comoDonoMax.fornecedor.create({ data: { organizacaoId: orgMax, nome: "TERCEIRA" } });
    expect(await admin.fornecedor.count({ where: { organizacaoId: orgMax } })).toBeGreaterThanOrEqual(2);
  });
});
