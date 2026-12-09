/**
 * O caminho da proposta avulsa até o pedido, pelas ações de verdade.
 *
 * Proposta para quem ainda não é cliente NÃO vira pedido: os itens nascem de
 * conta, sem produto, e o pedido precisa de cliente cadastrado e de produto em
 * cada linha. O que se protege aqui é que esse bloqueio exista no servidor, e
 * não só na tela — e que o caminho de saída (cadastrar o cliente, depois os
 * produtos) funcione sem perder a conta nem o preço cotado.
 *
 * A sessão é simulada com o cliente administrativo, que passa por cima da RLS:
 * o isolamento entre escritórios tem testes próprios em `db.itest.ts`.
 *
 * Exige banco configurado. Rode com:  npm run test:db
 */

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { dbAdministrativo } from "@/lib/db";
import { nomeDeTeste } from "../../../../test/nome-de-teste";

const admin = dbAdministrativo();
// O usuário é de verdade: o pedido e a proposta gravam quem os criou, e a
// chave estrangeira recusaria um id inventado.
const sessao = { organizacaoId: "", usuarioId: "" };

vi.mock("@/lib/sessao", () => ({
  escopoAtual: async () => ({
    organizacaoId: sessao.organizacaoId,
    usuarioId: sessao.usuarioId,
    papel: "ADMIN",
    ehAdmin: true,
    plano: "PRO",
    podeCadastrar: true,
    db: admin,
  }),
  exigirAdmin: async () => {},
  exigirCadastro: async () => {},
}));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

/** `redirect` do Next interrompe a ação lançando; aqui ele lança o destino. */
class Redirecionou extends Error {
  constructor(readonly destino: string) {
    super(`redirect ${destino}`);
  }
}
vi.mock("next/navigation", () => ({
  redirect: (destino: string) => {
    throw new Redirecionou(destino);
  },
}));

const { adicionarItem, adicionarItemPorConta, cadastrarProdutosDaProposta, converterEmPedido } =
  await import("./acoes");
const { criarClienteDaProposta, excluirCliente } = await import("../clientes/acoes");
const { criarProduto, criarProdutoDoItem, excluirProduto } = await import("../produtos/acoes");
const { excluirFornecedor } = await import("../fornecedores/acoes");

let fornecedorId = "";
let aditivoId = "";
let orcamentoId = "";

function formulario(campos: Record<string, string>, aditivos: string[] = []): FormData {
  const formData = new FormData();
  for (const [campo, valor] of Object.entries(campos)) formData.set(campo, valor);
  for (const aditivo of aditivos) formData.append("aditivos", aditivo);
  return formData;
}

/** O que `ContaItem` envia para um saco 30×40×0,06 de PEAD. */
const SACO = {
  familia: "SACO",
  material: "PEAD",
  larguraCm: "30",
  comprimentoCm: "40",
  espessuraMm: "0,06",
  densidade: "0,1",
  fatorKg: "14,00",
  descricao: "30x40x0,06 S/SF PEAD C/ DESLIZANTE",
  unidade: "MIL",
  quantidade: "5",
};

beforeAll(async () => {
  const organizacao = await admin.organizacao.create({
    data: { nome: nomeDeTeste("Teste proposta avulsa") },
  });
  sessao.organizacaoId = organizacao.id;
  const dono = await admin.usuario.create({
    data: {
      organizacaoId: organizacao.id,
      nome: "Dono",
      email: `dono-${organizacao.id}@teste.local`,
      senhaHash: "x",
      papel: "ADMIN",
    },
  });
  sessao.usuarioId = dono.id;

  const fornecedor = await admin.fornecedor.create({
    data: { organizacaoId: organizacao.id, nome: "ALFAPLAST" },
  });
  fornecedorId = fornecedor.id;

  const aditivo = await admin.aditivo.create({
    data: {
      fornecedorId,
      nome: "Deslizante",
      sufixoDescricao: "C/ DESLIZANTE",
      tipo: "POR_KG",
      valor: "1",
    },
  });
  aditivoId = aditivo.id;

  const orcamento = await admin.orcamento.create({
    data: {
      organizacaoId: organizacao.id,
      fornecedorId,
      clienteAvulsoNome: "SIRIFLEX",
      clienteAvulsoMunicipio: "Vale Verde",
      numero: 1,
    },
  });
  orcamentoId = orcamento.id;
});

afterAll(async () => {
  await admin.organizacao.deleteMany({ where: { id: sessao.organizacaoId } });
});

/**
 * A recusa volta como estado (a frase que a tela mostra embaixo do botão); o
 * sucesso interrompe com o `redirect` para o pedido novo.
 */
async function pedirPedido() {
  try {
    const estado = await converterEmPedido(orcamentoId, {}, new FormData());
    if (estado.erro) return estado.erro;
  } catch (erro) {
    return erro;
  }
  throw new Error("converterEmPedido deveria ter recusado ou redirecionado");
}

describe("proposta para quem ainda não é cliente", () => {
  it("não lança produto do catálogo", async () => {
    const estado = await adicionarItem(orcamentoId, {}, formulario({ produtoId: "x" }));
    expect(estado.erro).toMatch(/conta/);
  });

  it("lança o item pela conta, sem produto, com o preço da fórmula", async () => {
    const estado = await adicionarItemPorConta(orcamentoId, {}, formulario(SACO, [aditivoId]));
    expect(estado.erro).toBeUndefined();

    const [item] = await admin.orcamentoItem.findMany({ where: { orcamentoId } });

    // 30 × 40 × 0,06 × 0,1 = 7,2 kg; × (14 + 1 do aditivo) = 108 o milheiro.
    expect(item.produtoId).toBeNull();
    expect(item.precoUnitario.toString()).toBe("108");
    expect(item.totalSemIpi.toString()).toBe("540");
    expect(item.pesoKg.toString()).toBe("36");
    expect(item.conta).toMatchObject({ espessuraMm: "0,06", aditivos: [aditivoId] });
  });

  it("recusa aditivo de outra indústria", async () => {
    const estado = await adicionarItemPorConta(
      orcamentoId,
      {},
      formulario(SACO, ["00000000-0000-0000-0000-000000000001"]),
    );
    expect(estado.erro).toMatch(/aditivo/);
  });

  it("não vira pedido", async () => {
    const erro = await pedirPedido();
    expect(String(erro)).toMatch(/não vira pedido/);
  });
});

describe("depois de cadastrar o cliente", () => {
  let clienteId = "";

  beforeAll(async () => {
    // Uma fita também, para cadastrar esta pelo Novo produto e o saco em lote.
    const estado = await adicionarItemPorConta(
      orcamentoId,
      {},
      formulario({
        familia: "FITA",
        material: "Fita adesiva",
        precoCaixa: "120",
        descricao: "Fita adesiva 45x100",
        unidade: "CX",
        quantidade: "2",
      }),
    );
    expect(estado.erro).toBeUndefined();

    const cadastro = criarClienteDaProposta(
      orcamentoId,
      {},
      formulario({ apelido: "SIRIFLEX", razaoSocial: "SIRIFLEX LTDA", cnpj: "" }),
    );
    await expect(cadastro).rejects.toMatchObject({ destino: `/orcamentos/${orcamentoId}` });

    const orcamento = await admin.orcamento.findUniqueOrThrow({ where: { id: orcamentoId } });
    expect(orcamento.clienteId).not.toBeNull();
    expect(orcamento.clienteAvulsoNome).toBeNull();
    clienteId = orcamento.clienteId!;
  });

  it("ainda não vira pedido enquanto houver item sem produto", async () => {
    const erro = await pedirPedido();
    expect(String(erro)).toMatch(/Falta cadastrar 2 itens/);
  });

  it("o Novo produto só aceita o cliente e a indústria da proposta", async () => {
    const fita = await admin.orcamentoItem.findFirstOrThrow({
      where: { orcamentoId, familia: "FITA" },
    });
    const campos = {
      familia: "FITA",
      material: "Fita adesiva",
      precoCaixa: "120",
      descricao: "Fita adesiva 45x100",
      fornecedorId,
      codigoFornecedor: "F-45",
    };

    const semCliente = await criarProdutoDoItem(fita.id, {}, formulario(campos));
    expect(semCliente.erro).toMatch(/cliente da proposta/);

    const certo = criarProdutoDoItem(fita.id, {}, formulario({ ...campos, clienteId }));
    await expect(certo).rejects.toMatchObject({ destino: `/orcamentos/${orcamentoId}` });

    const ligada = await admin.orcamentoItem.findUniqueOrThrow({
      where: { id: fita.id },
      include: { produto: true },
    });
    expect(ligada.produto?.clienteId).toBe(clienteId);
    expect(ligada.codigoFornecedor).toBe("F-45");
    // O item é o que o cliente recebeu: o preço cotado não muda.
    expect(ligada.precoUnitario.toString()).toBe("120");
  });

  it("cadastra o resto de uma vez, como produtos do cliente", async () => {
    const estado = await cadastrarProdutosDaProposta(orcamentoId, {}, new FormData());
    expect(estado.erro).toBeUndefined();

    const saco = await admin.orcamentoItem.findFirstOrThrow({
      where: { orcamentoId, familia: "SACO" },
      include: { produto: { include: { aditivos: true } } },
    });

    expect(saco.produto?.clienteId).toBe(clienteId);
    expect(saco.produto?.espessuraMm?.toString()).toBe("0.06");
    expect(saco.produto?.fatorKg?.toString()).toBe("14");
    expect(saco.produto?.aditivos.map((a) => a.aditivoId)).toEqual([aditivoId]);
    expect(saco.produto?.descricao).toBe(SACO.descricao);
  });

  it("e aí vira pedido, num clique só: aberta, ela sai aceita", async () => {
    const antes = await admin.orcamento.findUniqueOrThrow({ where: { id: orcamentoId } });
    expect(antes.status).toBe("ABERTO");

    const erro = await pedirPedido();
    expect(erro).toBeInstanceOf(Redirecionou);

    const depois = await admin.orcamento.findUniqueOrThrow({ where: { id: orcamentoId } });
    expect(depois.status).toBe("ACEITO");

    const pedido = await admin.pedido.findFirstOrThrow({
      where: { orcamentoId },
      include: { itens: true },
    });
    expect(pedido.clienteId).toBe(clienteId);
    expect(pedido.itens.every((i) => i.produtoId !== null)).toBe(true);
  });

  it("o cliente que já tem pedido não pode ser apagado", async () => {
    const estado = await excluirCliente(clienteId, {}, new FormData());
    expect(estado.erro).toMatch(/1 pedido/);
    expect(await admin.cliente.count({ where: { id: clienteId } })).toBe(1);
  });
});

describe("linha vinda do SICOV, sem conta guardada", () => {
  it("vira produto pelo Novo produto e o item passa a ser ele", async () => {
    const cliente = await admin.cliente.create({
      data: { organizacaoId: sessao.organizacaoId, apelido: "IGOR", razaoSocial: "IGOR LTDA" },
    });
    const proposta = await admin.orcamento.create({
      data: {
        organizacaoId: sessao.organizacaoId,
        fornecedorId,
        clienteId: cliente.id,
        numero: 3,
        itens: {
          create: {
            ordem: 1,
            familia: "STRETCH",
            descricao: "Filme Stretch 500x17",
            unidade: "KG",
            quantidade: "100",
            precoUnitario: "17.98",
            totalSemIpi: "1798",
            valorIpi: "0",
            total: "1798",
          },
        },
      },
      include: { itens: true },
    });
    const [item] = proposta.itens;
    expect(item.conta).toBeNull();

    const salvar = criarProdutoDoItem(
      item.id,
      {},
      formulario({
        familia: "STRETCH",
        material: "Stretch",
        precoKg: "17,98",
        descricao: item.descricao,
        fornecedorId,
        clienteId: cliente.id,
      }),
    );
    await expect(salvar).rejects.toMatchObject({ destino: `/orcamentos/${proposta.id}` });

    const ligado = await admin.orcamentoItem.findUniqueOrThrow({
      where: { id: item.id },
      include: { produto: true },
    });
    expect(ligado.produto?.clienteId).toBe(cliente.id);
    expect(ligado.produto?.precoKg?.toString()).toBe("17.98");
  });
});

describe("apagar o cliente cadastrado pela proposta", () => {
  let propostaId = "";
  let clienteId = "";

  beforeAll(async () => {
    const proposta = await admin.orcamento.create({
      data: {
        organizacaoId: sessao.organizacaoId,
        fornecedorId,
        clienteAvulsoNome: "ZETA QUIMICA",
        clienteAvulsoMunicipio: "Rio Claro",
        numero: 4,
      },
    });
    propostaId = proposta.id;

    const estado = await adicionarItemPorConta(propostaId, {}, formulario(SACO, [aditivoId]));
    expect(estado.erro).toBeUndefined();

    const cadastro = criarClienteDaProposta(
      propostaId,
      {},
      formulario({
        apelido: "ZETA QUIMICA",
        razaoSocial: "ZETA QUIMICA LTDA",
        municipio: "Rio Claro",
        cnpj: "",
      }),
    );
    await expect(cadastro).rejects.toMatchObject({ destino: `/orcamentos/${propostaId}` });
    const ligada = await admin.orcamento.findUniqueOrThrow({ where: { id: propostaId } });
    clienteId = ligada.clienteId!;

    const todos = await cadastrarProdutosDaProposta(propostaId, {}, new FormData());
    expect(todos.erro).toBeUndefined();
  });

  it("a proposta volta a ser de quem não é cliente, com nome e cidade", async () => {
    const apagar = excluirCliente(clienteId, {}, new FormData());
    await expect(apagar).rejects.toMatchObject({ destino: "/clientes" });

    const proposta = await admin.orcamento.findUniqueOrThrow({
      where: { id: propostaId },
      include: { itens: true },
    });
    expect(proposta.clienteId).toBeNull();
    expect(proposta.clienteAvulsoNome).toBe("ZETA QUIMICA");
    expect(proposta.clienteAvulsoMunicipio).toBe("Rio Claro");

    // A linha volta a ser conta, com as medidas do produto que foi apagado.
    const [item] = proposta.itens;
    expect(item.produtoId).toBeNull();
    expect(item.conta).toMatchObject({
      familia: "SACO",
      espessuraMm: "0,06",
      fatorKg: "14,00",
      aditivos: [aditivoId],
    });
    expect(item.precoUnitario.toString()).toBe("108");

    expect(await admin.cliente.count({ where: { id: clienteId } })).toBe(0);
    expect(await admin.produto.count({ where: { clienteId } })).toBe(0);
  });

  it("e recadastrar o cliente refaz o produto com Cadastrar todos", async () => {
    const cadastro = criarClienteDaProposta(
      propostaId,
      {},
      formulario({ apelido: "ZETA QUIMICA", razaoSocial: "ZETA QUIMICA LTDA", cnpj: "" }),
    );
    await expect(cadastro).rejects.toMatchObject({ destino: `/orcamentos/${propostaId}` });

    const todos = await cadastrarProdutosDaProposta(propostaId, {}, new FormData());
    expect(todos.erro).toBeUndefined();

    const item = await admin.orcamentoItem.findFirstOrThrow({
      where: { orcamentoId: propostaId },
      include: { produto: { include: { aditivos: true } } },
    });
    expect(item.produto?.espessuraMm?.toString()).toBe("0.06");
    expect(item.produto?.fatorKg?.toString()).toBe("14");
    expect(item.produto?.aditivos.map((a) => a.aditivoId)).toEqual([aditivoId]);
  });

  it("excluir o produto devolve a linha à conta, com as medidas dele", async () => {
    const antes = await admin.orcamentoItem.findFirstOrThrow({ where: { orcamentoId: propostaId } });

    const apagar = excluirProduto(antes.produtoId!, {}, new FormData());
    await expect(apagar).rejects.toMatchObject({ destino: "/produtos" });

    const depois = await admin.orcamentoItem.findUniqueOrThrow({ where: { id: antes.id } });
    expect(depois.produtoId).toBeNull();
    expect(depois.conta).toMatchObject({ espessuraMm: "0,06", aditivos: [aditivoId] });
    expect(depois.precoUnitario.toString()).toBe("108");
  });
});

describe("excluir indústria", () => {
  it("com proposta, recusa dizendo por quê — em vez do erro do banco", async () => {
    const industria = await admin.fornecedor.create({
      data: { organizacaoId: sessao.organizacaoId, nome: "SÓ COM PROPOSTA" },
    });
    await admin.orcamento.create({
      data: {
        organizacaoId: sessao.organizacaoId,
        fornecedorId: industria.id,
        clienteAvulsoNome: "ALGUÉM",
        numero: 6,
      },
    });

    const estado = await excluirFornecedor(industria.id, {}, new FormData());
    expect(estado.erro).toMatch(/1 proposta e não pode ser excluída/);
    expect(await admin.fornecedor.count({ where: { id: industria.id } })).toBe(1);
  });
});

describe("saco vendido por quilo", () => {
  it("entra com o preço do kg = fator + aditivo por kg, e pesa a própria quantidade", async () => {
    const proposta = await admin.orcamento.create({
      data: {
        organizacaoId: sessao.organizacaoId,
        fornecedorId,
        clienteAvulsoNome: "QUEM COMPRA A PESO",
        numero: 5,
      },
    });

    const estado = await adicionarItemPorConta(
      proposta.id,
      {},
      formulario({ ...SACO, unidade: "KG", quantidade: "120" }, [aditivoId]),
    );
    expect(estado.erro).toBeUndefined();

    const [item] = await admin.orcamentoItem.findMany({ where: { orcamentoId: proposta.id } });

    // Fator 14 + deslizante 1 por kg = 15 o quilo; 120 kg = 1.800.
    expect(item.unidade).toBe("KG");
    expect(item.precoUnitario.toString()).toBe("15");
    expect(item.totalSemIpi.toString()).toBe("1800");
    expect(item.pesoKg.toString()).toBe("120");
  });
});

describe("tipos vendidos por milheiro", () => {
  /** O que `ContaItem` envia para o conjunto. */
  const CONJUNTO = {
    familia: "FRASCO_TAMPA",
    material: "PEAD",
    complemento: "Oval Branco",
    capacidade: "500",
    capacidadeUnidade: "mL",
    diametroMm: "28",
    materialTampa: "PP",
    complementoTampa: "Flip Top Azul",
    precoAvulso: "1.250,00",
    descricao: "Frasco 500mL PEAD Oval Branco + Tampa 28mm PP Flip Top Azul",
    unidade: "MIL",
    quantidade: "2",
  };

  async function proposta(numero: number) {
    return admin.orcamento.create({
      data: {
        organizacaoId: sessao.organizacaoId,
        fornecedorId,
        clienteAvulsoNome: "QUEM COMPRA EMBALAGEM",
        numero,
      },
    });
  }

  it("lança pela conta, com o preço do milheiro digitado", async () => {
    const { id } = await proposta(16);

    const estado = await adicionarItemPorConta(id, {}, formulario(CONJUNTO));
    expect(estado.erro).toBeUndefined();

    const [item] = await admin.orcamentoItem.findMany({ where: { orcamentoId: id } });

    expect(item.familia).toBe("FRASCO_TAMPA");
    expect(item.unidade).toBe("MIL");
    expect(item.precoUnitario.toString()).toBe("1250");
    expect(item.totalSemIpi.toString()).toBe("2500");
    expect(item.descricao).toBe(CONJUNTO.descricao);
    expect(item.conta).toMatchObject({ diametroMm: "28", complementoTampa: "Flip Top Azul" });
  });

  it("por unidade, o preço é o milheiro dividido por mil", async () => {
    const { id } = await proposta(17);

    const estado = await adicionarItemPorConta(
      id,
      {},
      formulario({ ...CONJUNTO, unidade: "UN", quantidade: "500" }),
    );
    expect(estado.erro).toBeUndefined();

    const [item] = await admin.orcamentoItem.findMany({ where: { orcamentoId: id } });

    expect(item.precoUnitario.toString()).toBe("1.25");
    expect(item.totalSemIpi.toString()).toBe("625");
  });

  it("recusa a conta sem a medida, apontando o campo", async () => {
    const { id } = await proposta(18);

    const estado = await adicionarItemPorConta(
      id,
      {},
      formulario({ ...CONJUNTO, diametroMm: "" }),
    );

    expect(estado.erro).toMatch(/diâmetro/);
    expect(estado.campo).toBe("diametroMm");
  });

  it("vira produto do cliente com as medidas e as duas peças", async () => {
    const { id } = await proposta(19);
    await adicionarItemPorConta(id, {}, formulario(CONJUNTO));

    const cliente = await admin.cliente.create({
      data: {
        organizacaoId: sessao.organizacaoId,
        apelido: "EMBALAGENS LTDA",
        razaoSocial: "Embalagens LTDA",
      },
    });
    await admin.orcamento.update({
      where: { id },
      data: { clienteId: cliente.id, clienteAvulsoNome: null },
    });

    const estado = await cadastrarProdutosDaProposta(id, {}, new FormData());
    expect(estado.erro).toBeUndefined();

    const item = await admin.orcamentoItem.findFirstOrThrow({
      where: { orcamentoId: id },
      include: { produto: true },
    });

    expect(item.produto).toMatchObject({
      familia: "FRASCO_TAMPA",
      capacidadeUnidade: "mL",
      materialTampa: "PP",
      complementoTampa: "Flip Top Azul",
      unidadeAvulsa: "MIL",
      descricao: CONJUNTO.descricao,
    });
    expect(item.produto?.capacidade?.toString()).toBe("500");
    expect(item.produto?.diametroMm?.toString()).toBe("28");
    expect(item.produto?.precoAvulso?.toString()).toBe("1250");
  });
});

describe("cadastrar produto", () => {
  it("salva e volta para a lista de produtos", async () => {
    const descricao = "Tampa 28mm para voltar à lista";

    await expect(
      criarProduto(
        {},
        formulario({ familia: "TAMPA", fornecedorId, descricao, diametroMm: "28", precoAvulso: "900,00" }),
      ),
    ).rejects.toMatchObject({ destino: "/produtos" });

    const gravados = await admin.produto.count({
      where: { organizacaoId: sessao.organizacaoId, descricao },
    });
    expect(gravados).toBe(1);
  });

  it("recusado, continua na tela com o erro", async () => {
    const estado = await criarProduto(
      {},
      formulario({ familia: "TAMPA", fornecedorId, descricao: "Tampa sem medida", precoAvulso: "900,00" }),
    );

    expect(estado.campo).toBe("diametroMm");
  });
});
