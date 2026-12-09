/**
 * Testes da mensalidade. É o valor que vai para a cobrança no Asaas.
 */

import { describe, expect, it } from "vitest";

import { planoDaUrl, prepostosExtras, temEquipe, valorMensal } from "./planos";

describe("valorMensal", () => {
  it("Solo custa o preço base, sem preposto", () => {
    expect(valorMensal("PADRAO").toString()).toBe("79");
  });

  it("Solo ignora preposto que tenha sobrado de quando era Max", () => {
    expect(valorMensal("PADRAO", 4).toString()).toBe("79");
    expect(prepostosExtras("PADRAO", 4)).toBe(0);
  });

  it("Max cobre até 3 prepostos na mensalidade", () => {
    expect(valorMensal("PLUS", 0).toString()).toBe("189");
    expect(valorMensal("PLUS", 3).toString()).toBe("189");
  });

  it("Max cobra cada preposto além do terceiro", () => {
    expect(prepostosExtras("PLUS", 5)).toBe(2);
    expect(valorMensal("PLUS", 5).toString()).toBe("287");
  });

  it("Fornecedor cobra R$ 79 por pessoa, o administrador incluído", () => {
    expect(valorMensal("FORNECEDOR", 0).toString()).toBe("79");
    expect(valorMensal("FORNECEDOR", 1).toString()).toBe("158");
    // O dono e 9 vendedores: 10 pessoas.
    expect(valorMensal("FORNECEDOR", 9).toString()).toBe("790");
    expect(prepostosExtras("FORNECEDOR", 9)).toBe(9);
  });
});

describe("temEquipe", () => {
  it("só o Solo trabalha sozinho", () => {
    expect(temEquipe("PADRAO")).toBe(false);
    expect(temEquipe("PLUS")).toBe(true);
    expect(temEquipe("FORNECEDOR")).toBe(true);
  });
});

describe("planoDaUrl", () => {
  it("reconhece os três planos", () => {
    expect(planoDaUrl("solo")?.codigo).toBe("PADRAO");
    expect(planoDaUrl("max")?.codigo).toBe("PLUS");
    expect(planoDaUrl("fornecedor")?.codigo).toBe("FORNECEDOR");
  });

  it("recusa o que não é plano", () => {
    expect(planoDaUrl("PLUS")).toBeNull();
    expect(planoDaUrl("FORNECEDOR")).toBeNull();
    expect(planoDaUrl(undefined)).toBeNull();
  });
});
