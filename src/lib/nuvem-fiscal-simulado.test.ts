/**
 * O modo simulado da nota fiscal: as funções de `nuvem-fiscal.ts` respondem
 * como o Nuvem Fiscal, sem rede, com `NUVEM_FISCAL_AMBIENTE="simulado"` — e
 * nunca na produção.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ambienteFiscal,
  avisoDoAmbienteFiscal,
  baixarPdfDaNfse,
  baixarXmlDaNfse,
  buscarNfsePorReferencia,
  cancelarNfse,
  configurarNfse,
  consultarNfse,
  emissaoSimulada,
  emitirNfse,
  enviarCertificado,
  ErroNuvemFiscal,
  notaFiscalConfigurada,
  salvarEmpresa,
} from "./nuvem-fiscal";

/** Um CNPJ por teste: a memória do simulador é do processo, e a numeração é por empresa. */
let cnpj = 10_000_000_000_000;
const proximoCnpj = () => String(++cnpj);

const dps = (cnpjDoPrestador: string, descricao = "Comissão sobre vendas de novembro de 2026.") => ({
  dCompet: "2026-11-01",
  prest: { CNPJ: cnpjDoPrestador },
  toma: { CNPJ: "12345678000195", xNome: "QUALYPLAST EMBALAGENS LTDA" },
  serv: { cServ: { cTribNac: "100901", xDescServ: descricao } },
  valores: { vServPrest: { vServ: 1234.56 } },
});

beforeEach(() => {
  vi.stubEnv("NUVEM_FISCAL_AMBIENTE", "simulado");
  vi.stubEnv("NUVEM_FISCAL_URL", "");
  vi.stubEnv("NUVEM_FISCAL_CLIENT_ID", "");
  vi.stubEnv("NUVEM_FISCAL_CLIENT_SECRET", "");
  // O motor de layout do PDF carrega o próprio wasm de uma URL `data:`; rede é http(s).
  const fetchDeVerdade = globalThis.fetch;
  vi.stubGlobal("fetch", (entrada: RequestInfo | URL, opcoes?: RequestInit) => {
    if (/^https?:/.test(String(entrada instanceof Request ? entrada.url : entrada))) {
      throw new Error("o modo simulado não pode ir à rede");
    }
    return fetchDeVerdade(entrada, opcoes);
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("ligar", () => {
  it("sozinha, a variável liga a emissão, como homologação e com o aviso de simulado", () => {
    expect(emissaoSimulada()).toBe(true);
    expect(notaFiscalConfigurada()).toBe(true);
    expect(ambienteFiscal()).toBe("homologacao");
    expect(avisoDoAmbienteFiscal()).toMatch(/^Modo simulado/);
  });

  it("na produção, não liga", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(emissaoSimulada()).toBe(false);
    expect(notaFiscalConfigurada()).toBe(false);
  });
});

describe("a nota", () => {
  it("emite com a numeração da empresa, sem repetir a referência", async () => {
    const prestador = proximoCnpj();
    await salvarEmpresa({
      cnpj: prestador,
      razaoSocial: "ESCRITÓRIO TESTE LTDA",
      inscricaoMunicipal: null,
      email: "a@b.com",
      telefone: null,
      endereco: {
        logradouro: "Rua A",
        numero: "1",
        complemento: null,
        bairro: "Centro",
        codigoMunicipio: "3513603",
        cidade: "Descalvado",
        uf: "SP",
        cep: "13690000",
      },
    });
    await configurarNfse(prestador, { opSimpNac: 3, regApTribSN: 1 }, { serie: "1", proximoNumero: 41 });

    const primeira = await emitirNfse("ref-1", dps(prestador));
    expect(primeira).toMatchObject({ status: "processando", numero: "41", ambiente: "homologacao" });
    expect(await consultarNfse(primeira.id)).toMatchObject({ status: "autorizada", numero: "41" });

    // Reenvio da mesma referência (a rede caiu): a mesma nota, não outra.
    expect((await emitirNfse("ref-1", dps(prestador))).id).toBe(primeira.id);
    expect(await buscarNfsePorReferencia(prestador, "ref-1")).toMatchObject({ id: primeira.id });
    expect((await emitirNfse("ref-2", dps(prestador))).numero).toBe("42");
  });

  it("“recusar” na descrição: negada, com o motivo", async () => {
    const nota = await emitirNfse("ref-r", dps(proximoCnpj(), "Teste para RECUSAR a nota."));
    expect(nota.status).toBe("negada");
    expect(nota.mensagens?.[0].descricao).toMatch(/Recusa simulada/);
  });

  it("“demorar” na descrição: processando por 30 segundos", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-09T10:00:00") });
    const nota = await emitirNfse("ref-d", dps(proximoCnpj(), "Teste para demorar."));

    vi.setSystemTime(new Date("2026-12-09T10:00:20"));
    expect((await consultarNfse(nota.id))?.status).toBe("processando");
    vi.setSystemTime(new Date("2026-12-09T10:00:31"));
    expect((await consultarNfse(nota.id))?.status).toBe("autorizada");
  });

  it("PDF, XML e cancelamento", async () => {
    const nota = await emitirNfse("ref-a", dps(proximoCnpj(), "Comissão <novembro> & cia."));

    const pdf = await baixarPdfDaNfse(nota.id);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    const xml = (await baixarXmlDaNfse(nota.id)).toString();
    expect(xml).toContain("SEM VALOR FISCAL");
    expect(xml).toContain("Comissão &lt;novembro&gt; &amp; cia.");
    expect(xml).toContain("<vServ>1234.56</vServ>");

    expect(await cancelarNfse(nota.id, "1", "Valor emitido errado, a indústria pagou menos.")).toEqual({
      status: "concluido",
    });
    expect((await consultarNfse(nota.id))?.status).toBe("cancelada");
  });

  it("depois de reiniciar o servidor, a nota antiga ainda abre pelo número do id", async () => {
    expect(await consultarNfse("sim_77_abcd1234")).toMatchObject({ status: "autorizada", numero: "77" });
    expect(await consultarNfse("outro-id")).toBeNull();
  });
});

describe("o certificado", () => {
  it("qualquer arquivo serve, com validade de um ano; a senha “errada” não abre", async () => {
    const prestador = proximoCnpj();
    const certificado = await enviarCertificado(prestador, Buffer.from("x"), "1234");
    expect(certificado.cnpj).toBe(prestador);
    expect(certificado.validoAte.getTime()).toBeGreaterThan(Date.now() + 360 * 86_400_000);

    const recusa = await enviarCertificado(prestador, Buffer.from("x"), "errada").catch((erro: unknown) => erro);
    expect(recusa).toBeInstanceOf(ErroNuvemFiscal);
    expect((recusa as ErroNuvemFiscal).detalhe).toMatch(/password/);
  });
});
