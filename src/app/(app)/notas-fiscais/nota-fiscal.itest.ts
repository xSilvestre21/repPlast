/**
 * A nota fiscal da comissão, pelas ações de verdade e com o RLS de verdade.
 *
 * O que se protege:
 *   - só o administrador lê e grava as notas e o cadastro fiscal (o preposto,
 *     nem pelo banco), e outro escritório não vê nada;
 *   - a nota não aponta para a indústria de outro escritório;
 *   - a emissão grava o número e o XML da autorizada, o motivo da recusada, e
 *     deixa "processando" a que ficou sem resposta — que o "Atualizar" acha
 *     pela referência, sem emitir outra;
 *   - a indústria com cadastro incompleto e o plano Fornecedor são recusados
 *     antes de qualquer envio;
 *   - o cancelamento pede a justificativa e grava a nota cancelada.
 *
 * O Nuvem Fiscal e o ViaCEP são simulados: nada sai daqui.
 *
 * Rode com:  npx vitest run --config vitest.integration.config.mts nota-fiscal
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { competenciaDe } from "@/lib/comissao";
import { dbAdministrativo, dbParaOrganizacao } from "@/lib/db";
import { ErroParaUsuario } from "@/lib/erro-formulario";
import { nomeDeTeste } from "../../../../test/nome-de-teste";

const admin = dbAdministrativo();

/** Quem está "logado": mudado por teste. */
const sessao = {
  organizacaoId: "",
  usuarioId: "",
  papel: "ADMIN" as "ADMIN" | "REPRESENTANTE",
  plano: "PLUS" as "PADRAO" | "PLUS" | "FORNECEDOR",
};

vi.mock("@/lib/sessao", () => ({
  escopoAtual: async () => ({
    organizacaoId: sessao.organizacaoId,
    usuarioId: sessao.usuarioId,
    papel: sessao.papel,
    ehAdmin: sessao.papel === "ADMIN",
    plano: sessao.plano,
    podeCadastrar: sessao.papel === "ADMIN",
    db: dbParaOrganizacao(sessao.organizacaoId, { usuarioId: sessao.usuarioId, papel: sessao.papel }),
  }),
  exigirAdmin: async () => {
    if (sessao.papel !== "ADMIN") throw new ErroParaUsuario("Só quem administra o escritório pode fazer isso.");
  },
}));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

vi.mock("@/lib/cep", () => ({
  consultarCep: async () => ({
    logradouro: "Rua das Indústrias",
    bairro: "Distrito Industrial",
    cidade: "Descalvado",
    uf: "SP",
    ibge: "3513603",
  }),
}));

const provedor = vi.hoisted(() => ({
  emitirNfse: vi.fn(),
  consultarNfse: vi.fn(),
  buscarNfsePorReferencia: vi.fn(),
  cancelarNfse: vi.fn(),
  baixarXmlDaNfse: vi.fn(),
}));

vi.mock("@/lib/nuvem-fiscal", async (original) => ({
  ...(await original<typeof import("@/lib/nuvem-fiscal")>()),
  notaFiscalConfigurada: () => true,
  ambienteFiscal: () => "homologacao",
  sincronizarNfse: async () => {},
  ...provedor,
}));

const { ErroNuvemFiscal } = await import("@/lib/nuvem-fiscal");
const { atualizarNotaFiscal, cancelarNotaFiscal, emitirNotaDaComissao } = await import("./acoes");

const competencia = competenciaDe(new Date());

let org = "";
let outra = "";
let orgFornecedor = "";
let adminId = "";
let prepostoId = "";
let outraAdminId = "";
let fornecedorAdminId = "";
let industria = "";
let industriaIncompleta = "";
let industriaSemBairro = "";
let industriaDaOutra = "";

function formulario(campos: Record<string, string>): FormData {
  const formData = new FormData();
  for (const [campo, valor] of Object.entries(campos)) formData.set(campo, valor);
  return formData;
}

const comoAdmin = () => Object.assign(sessao, { organizacaoId: org, usuarioId: adminId, papel: "ADMIN", plano: "PLUS" });
const comoAdminDb = () => dbParaOrganizacao(org, { usuarioId: adminId, papel: "ADMIN" });
const comoPrepostoDb = () => dbParaOrganizacao(org, { usuarioId: prepostoId, papel: "REPRESENTANTE" });

const emitir = (valor = "1.234,56", fornecedorId = industria) =>
  emitirNotaDaComissao(fornecedorId, competencia, {}, formulario({ valor, descricao: "Comissão sobre vendas." }));

beforeAll(async () => {
  const usuario = (organizacaoId: string, nome: string, papel: "ADMIN" | "REPRESENTANTE") =>
    admin.usuario.create({
      data: { organizacaoId, nome, email: `${nome}-${organizacaoId}@teste.local`, senhaHash: "x", papel },
    });

  org = (await admin.organizacao.create({ data: { nome: nomeDeTeste("Escritório Nota"), plano: "PLUS" } })).id;
  outra = (await admin.organizacao.create({ data: { nome: nomeDeTeste("Outro Escritório"), plano: "PLUS" } })).id;
  orgFornecedor = (
    await admin.organizacao.create({ data: { nome: nomeDeTeste("Fábrica Nota"), plano: "FORNECEDOR" } })
  ).id;

  [adminId, prepostoId, outraAdminId, fornecedorAdminId] = (
    await Promise.all([
      usuario(org, "Dona", "ADMIN"),
      usuario(org, "Preposto", "REPRESENTANTE"),
      usuario(outra, "Outro", "ADMIN"),
      usuario(orgFornecedor, "Fabrica", "ADMIN"),
    ])
  ).map((u) => u.id);

  const completa = {
    razaoSocial: "QUALYPLAST EMBALAGENS LTDA",
    cnpj: "12.345.678/0001-95",
    email: "financeiro@qualyplast.com.br",
    cep: "13690-000",
    endereco: "Rua das Indústrias",
    numero: "505",
    bairro: "Distrito Industrial",
  };
  [industria, industriaIncompleta, industriaSemBairro, industriaDaOutra] = (
    await Promise.all([
      admin.fornecedor.create({ data: { organizacaoId: org, nome: "Qualyplast", ...completa } }),
      admin.fornecedor.create({ data: { organizacaoId: org, nome: "Sem Ficha" } }),
      // Como as que vieram do SICOV: tudo, menos o bairro.
      admin.fornecedor.create({ data: { organizacaoId: org, nome: "Do SICOV", ...completa, bairro: null } }),
      admin.fornecedor.create({ data: { organizacaoId: outra, nome: "Da Outra", ...completa } }),
    ])
  ).map((f) => f.id);

  const fiscal = {
    cnpj: "11222333000181",
    razaoSocial: "ESCRITÓRIO NOTA REPRESENTAÇÕES LTDA",
    email: "escritorio@teste.local",
    cep: "13690000",
    endereco: "Rua Alfa",
    numero: "1",
    bairro: "Centro",
    municipio: "Descalvado",
    uf: "SP",
    municipioIbge: "3513603",
    regime: "SIMPLES" as const,
    certificadoValidoAte: new Date(Date.now() + 365 * 86_400_000),
  };
  await admin.configuracaoFiscal.createMany({
    data: [
      { organizacaoId: org, ...fiscal },
      { organizacaoId: orgFornecedor, ...fiscal },
    ],
  });
});

afterAll(async () => {
  const ids = [org, outra, orgFornecedor].filter(Boolean);
  // A indústria com nota não some (Restrict): as notas saem antes.
  await admin.notaFiscal.deleteMany({ where: { organizacaoId: { in: ids } } });
  await admin.organizacao.deleteMany({ where: { id: { in: ids } } });
});

beforeEach(async () => {
  vi.clearAllMocks();
  provedor.baixarXmlDaNfse.mockResolvedValue(Buffer.from("<CompNFSe/>"));
  await admin.notaFiscal.deleteMany({ where: { organizacaoId: org } });
  comoAdmin();
});

describe("o RLS", () => {
  it("o preposto não lê nem grava nota nem cadastro fiscal", async () => {
    await admin.notaFiscal.create({
      data: { organizacaoId: org, fornecedorId: industria, competencia, valor: "10", descricao: "x", ambiente: "homologacao" },
    });
    const preposto = comoPrepostoDb();

    expect(await preposto.notaFiscal.findMany()).toEqual([]);
    expect(await preposto.configuracaoFiscal.findMany()).toEqual([]);
    await expect(
      preposto.notaFiscal.create({
        data: { organizacaoId: org, fornecedorId: industria, competencia, valor: "10", descricao: "x", ambiente: "homologacao" },
      }),
    ).rejects.toThrow();
    expect(await comoAdminDb().notaFiscal.count()).toBe(1);
  });

  it("outro escritório não vê, e a nota não aponta para a indústria dele", async () => {
    await admin.notaFiscal.create({
      data: { organizacaoId: org, fornecedorId: industria, competencia, valor: "10", descricao: "x", ambiente: "homologacao" },
    });
    const daOutra = dbParaOrganizacao(outra, { usuarioId: outraAdminId, papel: "ADMIN" });
    expect(await daOutra.notaFiscal.findMany()).toEqual([]);
    expect(await daOutra.configuracaoFiscal.findMany()).toEqual([]);

    await expect(
      comoAdminDb().notaFiscal.create({
        data: {
          organizacaoId: org,
          fornecedorId: industriaDaOutra,
          competencia,
          valor: "10",
          descricao: "x",
          ambiente: "homologacao",
        },
      }),
    ).rejects.toThrow();
  });
});

describe("emitirNotaDaComissao", () => {
  it("autorizada: grava o número e o XML, e manda a DPS com a indústria e o valor", async () => {
    provedor.emitirNfse.mockResolvedValue({ id: "nfse_1", status: "autorizada", numero: "123", codigo_verificacao: "ABC" });

    const estado = await emitir();

    expect(estado.erro).toBeUndefined();
    expect(estado.ok).toMatch(/nº 123 autorizada/);
    const [referencia, dps] = provedor.emitirNfse.mock.calls[0];
    expect(dps).toMatchObject({
      dCompet: `${competencia}-01`,
      prest: { CNPJ: "11222333000181" },
      toma: { CNPJ: "12345678000195", xNome: "QUALYPLAST EMBALAGENS LTDA", end: { endNac: { cMun: "3513603" } } },
      valores: { vServPrest: { vServ: 1234.56 } },
    });

    const nota = await admin.notaFiscal.findUniqueOrThrow({ where: { id: referencia } });
    expect(nota).toMatchObject({ status: "AUTORIZADA", numero: "123", codigoVerificacao: "ABC", idProvedor: "nfse_1" });
    expect(nota.valor.toFixed(2)).toBe("1234.56");
    expect(Buffer.from(nota.xml!).toString()).toBe("<CompNFSe/>");
  });

  it("recusada pela prefeitura: o motivo volta na tela e fica na nota", async () => {
    provedor.emitirNfse.mockResolvedValue({
      id: "nfse_2",
      status: "negada",
      mensagens: [{ codigo: "E0312", descricao: "Município do tomador inválido" }],
    });

    const estado = await emitir();

    expect(estado.erro).toMatch(/E0312 — Município do tomador inválido/);
    const nota = await admin.notaFiscal.findFirstOrThrow({ where: { organizacaoId: org } });
    expect(nota).toMatchObject({ status: "RECUSADA", motivo: "E0312 — Município do tomador inválido" });
  });

  it("dados recusados pelo provedor (400): a nota fica recusada com o detalhe", async () => {
    provedor.emitirNfse.mockRejectedValue(new ErroNuvemFiscal("400", 400, "CNPJ do tomador inválido"));

    const estado = await emitir();

    expect(estado.erro).toMatch(/CNPJ do tomador inválido/);
    expect(await admin.notaFiscal.findFirstOrThrow({ where: { organizacaoId: org } })).toMatchObject({
      status: "RECUSADA",
      motivo: "CNPJ do tomador inválido",
    });
  });

  it("sem resposta: fica processando, e o Atualizar a acha pela referência", async () => {
    provedor.emitirNfse.mockRejectedValue(new TypeError("fetch failed"));

    const estado = await emitir();
    expect(estado.erro).toMatch(/processando/);
    const nota = await admin.notaFiscal.findFirstOrThrow({ where: { organizacaoId: org } });
    expect(nota).toMatchObject({ status: "PROCESSANDO", idProvedor: null });

    provedor.buscarNfsePorReferencia.mockResolvedValue({ id: "nfse_3", status: "autorizada", numero: "124" });
    expect(await atualizarNotaFiscal(nota.id, {}, new FormData())).toEqual({});

    expect(provedor.buscarNfsePorReferencia).toHaveBeenCalledWith("11222333000181", nota.id);
    expect(await admin.notaFiscal.findUniqueOrThrow({ where: { id: nota.id } })).toMatchObject({
      status: "AUTORIZADA",
      numero: "124",
      idProvedor: "nfse_3",
    });
  });

  it("indústria sem CNPJ, razão social e endereço: recusa antes de enviar", async () => {
    const estado = await emitir("100,00", industriaIncompleta);

    expect(estado.erro).toMatch(/falta a razão social, o CNPJ, o CEP/);
    expect(provedor.emitirNfse).not.toHaveBeenCalled();
    expect(await admin.notaFiscal.count({ where: { organizacaoId: org } })).toBe(0);
  });

  it("indústria sem bairro (veio do SICOV): vale o bairro do CEP", async () => {
    provedor.emitirNfse.mockResolvedValue({ id: "nfse_4", status: "autorizada", numero: "125" });

    expect((await emitir("100,00", industriaSemBairro)).erro).toBeUndefined();
    expect(provedor.emitirNfse.mock.calls[0][1]).toMatchObject({ toma: { end: { xBairro: "Distrito Industrial" } } });
  });

  it("valor zero ou com letra é recusado no campo", async () => {
    expect(await emitir("0")).toMatchObject({ campo: "valor" });
    expect(await emitir("abc")).toMatchObject({ campo: "valor" });
    expect(provedor.emitirNfse).not.toHaveBeenCalled();
  });

  it("o preposto e o plano Fornecedor são recusados", async () => {
    Object.assign(sessao, { usuarioId: prepostoId, papel: "REPRESENTANTE" });
    expect((await emitir()).erro).toMatch(/Só quem administra/);

    Object.assign(sessao, { organizacaoId: orgFornecedor, usuarioId: fornecedorAdminId, papel: "ADMIN", plano: "FORNECEDOR" });
    expect((await emitir()).erro).toMatch(/plano Fornecedor/);

    expect(provedor.emitirNfse).not.toHaveBeenCalled();
  });
});

describe("cancelarNotaFiscal", () => {
  it("pede a justificativa, e grava a nota cancelada", async () => {
    const nota = await admin.notaFiscal.create({
      data: {
        organizacaoId: org,
        fornecedorId: industria,
        competencia,
        valor: "10",
        descricao: "x",
        ambiente: "homologacao",
        status: "AUTORIZADA",
        idProvedor: "nfse_9",
        numero: "9",
      },
    });

    expect(
      await cancelarNotaFiscal(nota.id, {}, formulario({ codigo: "1", justificativa: "curta" })),
    ).toMatchObject({ campo: "justificativa" });
    expect(provedor.cancelarNfse).not.toHaveBeenCalled();

    provedor.cancelarNfse.mockResolvedValue({ status: "concluido" });
    provedor.consultarNfse.mockResolvedValue({ id: "nfse_9", status: "cancelada", numero: "9" });
    const estado = await cancelarNotaFiscal(
      nota.id,
      {},
      formulario({ codigo: "1", justificativa: "Valor emitido errado, a indústria pagou menos." }),
    );

    expect(estado).toMatchObject({ ok: "Nota cancelada." });
    expect(provedor.cancelarNfse).toHaveBeenCalledWith("nfse_9", "1", "Valor emitido errado, a indústria pagou menos.");
    const cancelada = await admin.notaFiscal.findUniqueOrThrow({ where: { id: nota.id } });
    expect(cancelada.status).toBe("CANCELADA");
    expect(cancelada.canceladaEm).not.toBeNull();
  });
});
