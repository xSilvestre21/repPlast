import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";

import {
  descricaoSugerida,
  faltasDoTomador,
  listarFaltas,
  montarDps,
  motivoDasMensagens,
  regimeTributario,
  statusDoProvedor,
  valorSugerido,
  type TomadorDaNota,
} from "./nota-fiscal";

const QUALYPLAST: TomadorDaNota = {
  razaoSocial: "QUALYPLAST EMBALAGENS LTDA",
  cnpj: "12.345.678/0001-95",
  email: "financeiro@qualyplast.com.br",
  cep: "13690-000",
  endereco: "Rua das Indústrias",
  numero: "505",
  complemento: null,
  bairro: "Distrito Industrial",
};

describe("regimeTributario", () => {
  it("MEI, Simples (com o ISS dentro do Simples) e fora do Simples", () => {
    expect(regimeTributario("MEI")).toEqual({ opSimpNac: 2 });
    expect(regimeTributario("SIMPLES")).toEqual({ opSimpNac: 3, regApTribSN: 1 });
    expect(regimeTributario("OUTRO")).toEqual({ opSimpNac: 1 });
  });
});

describe("faltasDoTomador", () => {
  it("cadastro completo: nada falta", () => {
    expect(faltasDoTomador(QUALYPLAST)).toEqual([]);
  });

  it("indústria cadastrada só com o nome: diz tudo o que falta, na ordem da ficha", () => {
    const faltas = faltasDoTomador({
      razaoSocial: null,
      cnpj: null,
      email: null,
      cep: null,
      endereco: null,
      numero: null,
      complemento: null,
      bairro: null,
    });
    expect(faltas.map((f) => f.campo)).toEqual(["razaoSocial", "cnpj", "cep", "endereco", "numero", "bairro"]);
    expect(listarFaltas(faltas)).toBe(
      "a razão social, o CNPJ, o CEP, o logradouro, o número do endereço e o bairro",
    );
  });

  it("CNPJ pela metade conta como faltando; CPF vale", () => {
    expect(faltasDoTomador({ ...QUALYPLAST, cnpj: "12.345" }).map((f) => f.campo)).toEqual(["cnpj"]);
    expect(faltasDoTomador({ ...QUALYPLAST, cnpj: "123.456.789-09" })).toEqual([]);
  });
});

describe("valorSugerido", () => {
  it("primeira nota do mês: o recebido inteiro", () => {
    expect(valorSugerido("1234.56", []).toFixed(2)).toBe("1234.56");
  });

  it("segunda nota: a diferença — recusada e cancelada não contam", () => {
    const notas = [
      { status: "AUTORIZADA" as const, valor: "1000" },
      { status: "PROCESSANDO" as const, valor: "100" },
      { status: "RECUSADA" as const, valor: "500" },
      { status: "CANCELADA" as const, valor: "300" },
    ];
    expect(valorSugerido("1234.56", notas).toFixed(2)).toBe("134.56");
  });

  it("nota a mais do que o recebido: zero, nunca negativo", () => {
    expect(valorSugerido("100", [{ status: "AUTORIZADA", valor: "150" }]).toFixed(2)).toBe("0.00");
  });
});

describe("descricaoSugerida", () => {
  it("lista os pedidos em ordem, sem repetir o parcelado", () => {
    expect(descricaoSugerida("2026-11", [2260, 2253, 2254, 2253])).toBe(
      "Comissão sobre vendas de novembro de 2026 — pedidos 2253, 2254 e 2260.",
    );
  });

  it("um pedido só, e nenhum", () => {
    expect(descricaoSugerida("2026-11", [2253])).toBe("Comissão sobre vendas de novembro de 2026 — pedido 2253.");
    expect(descricaoSugerida("2026-11", [])).toBe("Comissão sobre vendas de novembro de 2026.");
  });
});

describe("montarDps", () => {
  const emitidaEm = new Date("2026-12-09T15:00:00.000Z");

  it("monta a declaração no padrão nacional", () => {
    const dps = montarDps(
      { cnpj: "98.765.432/0001-10", codigoServico: "100901", aliquotaIss: null },
      { ...QUALYPLAST, municipioIbge: "3513603" },
      { valor: new Decimal("1234.567"), descricao: "  Comissão de novembro.  ", competencia: "2026-11", emitidaEm },
    );

    expect(dps).toEqual({
      dhEmi: "2026-12-09T15:00:00.000Z",
      // O primeiro dia: emitir no meio do mês não deixa a competência depois da emissão.
      dCompet: "2026-11-01",
      prest: { CNPJ: "98765432000110" },
      toma: {
        CNPJ: "12345678000195",
        xNome: "QUALYPLAST EMBALAGENS LTDA",
        end: {
          endNac: { cMun: "3513603", CEP: "13690000" },
          xLgr: "Rua das Indústrias",
          nro: "505",
          xBairro: "Distrito Industrial",
        },
        email: "financeiro@qualyplast.com.br",
      },
      serv: { cServ: { cTribNac: "100901", xDescServ: "Comissão de novembro." } },
      valores: {
        vServPrest: { vServ: 1234.57 },
        trib: { tribMun: { tribISSQN: 1, tpRetISSQN: 1 }, totTrib: { indTotTrib: 0 } },
      },
    });
  });

  it("com alíquota do ISS informada, CPF no tomador e complemento", () => {
    const dps = montarDps(
      { cnpj: "98765432000110", codigoServico: "1009", aliquotaIss: "2.5" },
      { ...QUALYPLAST, cnpj: "123.456.789-09", complemento: "Galpão 2", email: null, municipioIbge: "3513603" },
      { valor: "100", descricao: "x", competencia: "2026-11", emitidaEm },
    );

    expect(dps.toma).toMatchObject({ CPF: "12345678909" });
    expect(dps.toma).not.toHaveProperty("CNPJ");
    expect(dps.toma).not.toHaveProperty("email");
    expect(dps.toma.end).toMatchObject({ xCpl: "Galpão 2" });
    expect(dps.serv.cServ.cTribNac).toBe("1009");
    expect(dps.valores.trib.tribMun).toEqual({ tribISSQN: 1, tpRetISSQN: 1, pAliq: 2.5 });
  });
});

describe("statusDoProvedor e motivoDasMensagens", () => {
  it("negada e erro são recusa; substituída conta como cancelada", () => {
    expect(statusDoProvedor("processando")).toBe("PROCESSANDO");
    expect(statusDoProvedor("autorizada")).toBe("AUTORIZADA");
    expect(statusDoProvedor("negada")).toBe("RECUSADA");
    expect(statusDoProvedor("erro")).toBe("RECUSADA");
    expect(statusDoProvedor("cancelada")).toBe("CANCELADA");
    expect(statusDoProvedor("substituida")).toBe("CANCELADA");
  });

  it("junta código, descrição e correção, uma mensagem por linha", () => {
    expect(
      motivoDasMensagens([
        { codigo: "E0014", descricao: "DPS já informada", correcao: "Use outro número" },
        { descricao: "Município do tomador inválido" },
      ]),
    ).toBe("E0014 — DPS já informada. Use outro número\nMunicípio do tomador inválido");
    expect(motivoDasMensagens([])).toBeNull();
    expect(motivoDasMensagens(undefined)).toBeNull();
  });
});
