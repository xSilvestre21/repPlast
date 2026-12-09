/**
 * O Nuvem Fiscal de mentira, para clicar no caminho inteiro da nota no PC sem
 * conta lá e sem certificado digital: `NUVEM_FISCAL_AMBIENTE="simulado"` no
 * `.env`, e nenhuma das outras três. Nada sai do computador.
 *
 * Só fora da produção (`emissaoSimulada`, em `nuvem-fiscal.ts`), e a subida da
 * produção recusa o valor (`lib/ambiente.ts`).
 *
 * As mesmas funções e as mesmas respostas do de verdade, com três caminhos
 * para ver cada situação da tela:
 *   - descrição com a palavra "recusar": a prefeitura recusa, com um motivo;
 *   - descrição com a palavra "demorar": fica processando por 30 segundos —
 *     para ver o "Atualizar";
 *   - senha do certificado "errada": o certificado não abre.
 *
 * O que foi emitido fica na memória do servidor: reiniciá-lo volta a
 * numeração para o início, e o PDF de uma nota antiga sai sem os dados dela.
 */

import "server-only";

import { randomBytes } from "node:crypto";

import {
  type CertificadoDoEmitente,
  type EmpresaEmitente,
  ErroNuvemFiscal,
  type NfseNoProvedor,
  type RegimeDoEmitente,
} from "./nuvem-fiscal";

const PROCESSANDO_MS = 30_000;

interface NotaSimulada {
  nfse: NfseNoProvedor;
  referencia: string;
  cnpj: string;
  prontaEm: number;
  emitidaEm: Date;
  infDPS: DpsSimulada;
}

/** O pedaço da DPS (`montarDps`) que o PDF e o XML mostram. */
interface DpsSimulada {
  dCompet?: string;
  prest?: { CNPJ?: string };
  toma?: { CNPJ?: string; CPF?: string; xNome?: string };
  serv?: { cServ?: { xDescServ?: string } };
  valores?: { vServPrest?: { vServ?: number } };
}

interface Estado {
  empresas: Map<string, { razaoSocial: string; proximoNumero: number }>;
  notas: Map<string, NotaSimulada>;
}

/* Em `globalThis`: a recarga do `next dev` refaz o módulo, e a memória ficaria para trás. */
const global = globalThis as typeof globalThis & { __nfseSimulada?: Estado };
const estado: Estado = (global.__nfseSimulada ??= { empresas: new Map(), notas: new Map() });

const empresaDe = (cnpj: string) => {
  let empresa = estado.empresas.get(cnpj);
  if (!empresa) {
    empresa = { razaoSocial: "Escritório (simulado)", proximoNumero: 1 };
    estado.empresas.set(cnpj, empresa);
  }
  return empresa;
};

const copia = (nfse: NfseNoProvedor): NfseNoProvedor => structuredClone(nfse);

/** O id carrega o número: depois de reiniciar o servidor, a nota antiga ainda abre. */
function notaPeloId(id: string): NotaSimulada | null {
  const nota = estado.notas.get(id);
  if (nota) {
    if (nota.nfse.status === "processando" && Date.now() >= nota.prontaEm) nota.nfse.status = "autorizada";
    return nota;
  }
  const numero = /^sim_(\d+)_/.exec(id)?.[1];
  if (!numero) return null;
  return {
    nfse: { id, status: "autorizada", numero, codigo_verificacao: "SIMULADA", ambiente: "homologacao" },
    referencia: "",
    cnpj: "",
    prontaEm: 0,
    emitidaEm: new Date(),
    infDPS: {},
  };
}

export async function salvarEmpresa(empresa: EmpresaEmitente): Promise<void> {
  empresaDe(empresa.cnpj).razaoSocial = empresa.razaoSocial;
}

export async function configurarNfse(
  cnpj: string,
  _regime: RegimeDoEmitente,
  numeracao: { serie: string; proximoNumero: number | null },
): Promise<void> {
  if (numeracao.proximoNumero) empresaDe(cnpj).proximoNumero = numeracao.proximoNumero;
}

export async function enviarCertificado(cnpj: string, _pfx: Buffer, senha: string): Promise<CertificadoDoEmitente> {
  if (senha === "errada") {
    throw new ErroNuvemFiscal("400", 400, "Senha do certificado inválida (password).");
  }
  const validoAte = new Date();
  validoAte.setFullYear(validoAte.getFullYear() + 1);
  return { validoAte, cnpj, nome: empresaDe(cnpj).razaoSocial };
}

export async function emitirNfse(referencia: string, infDPS: unknown): Promise<NfseNoProvedor> {
  const repetida = [...estado.notas.values()].find((nota) => nota.referencia === referencia);
  if (repetida) return copia(repetida.nfse);

  const dps = infDPS as DpsSimulada;
  const cnpj = dps.prest?.CNPJ ?? "";
  const descricao = (dps.serv?.cServ?.xDescServ ?? "").toLowerCase();
  const empresa = empresaDe(cnpj);
  const numero = String(empresa.proximoNumero++);
  const id = `sim_${numero}_${randomBytes(4).toString("hex")}`;

  const nfse: NfseNoProvedor = descricao.includes("recusar")
    ? {
        id,
        status: "negada",
        ambiente: "homologacao",
        mensagens: [
          {
            codigo: "E0001",
            descricao: "Recusa simulada: a descrição pediu para recusar",
            correcao: "Tire a palavra “recusar” da descrição e emita de novo",
          },
        ],
      }
    : {
        id,
        status: "processando",
        numero,
        codigo_verificacao: randomBytes(4).toString("hex").toUpperCase(),
        data_emissao: new Date().toISOString(),
        ambiente: "homologacao",
      };

  estado.notas.set(id, {
    nfse,
    referencia,
    cnpj,
    // "demorar": 30 segundos processando; o resto sai na primeira consulta.
    prontaEm: Date.now() + (descricao.includes("demorar") ? PROCESSANDO_MS : 0),
    emitidaEm: new Date(),
    infDPS: dps,
  });
  return copia(nfse);
}

export async function consultarNfse(id: string): Promise<NfseNoProvedor | null> {
  const nota = notaPeloId(id);
  return nota ? copia(nota.nfse) : null;
}

export async function buscarNfsePorReferencia(cnpj: string, referencia: string): Promise<NfseNoProvedor | null> {
  const nota = [...estado.notas.values()].find((n) => n.cnpj === cnpj && n.referencia === referencia);
  return nota ? consultarNfse(nota.nfse.id) : null;
}

export async function baixarPdfDaNfse(id: string): Promise<Buffer> {
  const nota = notaPeloId(id);
  if (!nota) throw new ErroNuvemFiscal("404", 404, "Nota simulada não encontrada.");
  const { gerarNfseSimulada } = await import("./pdf/documento-nfse-simulada");
  const tomador = nota.infDPS.toma;

  return gerarNfseSimulada({
    numero: nota.nfse.numero ?? "",
    codigoVerificacao: nota.nfse.codigo_verificacao ?? "",
    emitidaEm: nota.emitidaEm,
    cancelada: nota.nfse.status === "cancelada",
    prestador: nota.cnpj ? `${empresaDe(nota.cnpj).razaoSocial} — CNPJ ${nota.cnpj}` : "(reinicie e emita de novo)",
    tomador: tomador?.xNome ?? "",
    tomadorDocumento: tomador?.CNPJ ? `CNPJ ${tomador.CNPJ}` : tomador?.CPF ? `CPF ${tomador.CPF}` : "",
    descricao: nota.infDPS.serv?.cServ?.xDescServ ?? "",
    valor: nota.infDPS.valores?.vServPrest?.vServ ?? 0,
    competencia: nota.infDPS.dCompet?.slice(0, 7) ?? "",
  });
}

const xml = (texto: string) => texto.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export async function baixarXmlDaNfse(id: string): Promise<Buffer> {
  const nota = notaPeloId(id);
  if (!nota) throw new ErroNuvemFiscal("404", 404, "Nota simulada não encontrada.");
  const dps = nota.infDPS;

  return Buffer.from(
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<!-- NOTA SIMULADA, SEM VALOR FISCAL: modo de teste do RepPlast -->\n` +
      `<NFSe><infNFSe Id="${xml(nota.nfse.id)}">` +
      `<nNFSe>${xml(nota.nfse.numero ?? "")}</nNFSe>` +
      `<emit><CNPJ>${xml(nota.cnpj)}</CNPJ></emit>` +
      `<DPS><infDPS><dCompet>${xml(dps.dCompet ?? "")}</dCompet>` +
      `<toma><CNPJ>${xml(dps.toma?.CNPJ ?? "")}</CNPJ><xNome>${xml(dps.toma?.xNome ?? "")}</xNome></toma>` +
      `<serv><cServ><xDescServ>${xml(dps.serv?.cServ?.xDescServ ?? "")}</xDescServ></cServ></serv>` +
      `<valores><vServPrest><vServ>${dps.valores?.vServPrest?.vServ ?? 0}</vServ></vServPrest></valores>` +
      `</infDPS></DPS></infNFSe></NFSe>\n`,
  );
}

export async function cancelarNfse(
  id: string,
  _codigo: "1" | "2" | "9",
  _motivo: string,
): Promise<NonNullable<NfseNoProvedor["cancelamento"]>> {
  const nota = notaPeloId(id);
  if (!nota) throw new ErroNuvemFiscal("404", 404, "Nota simulada não encontrada.");
  nota.nfse.status = "cancelada";
  nota.nfse.cancelamento = { status: "concluido" };
  estado.notas.set(id, nota);
  return { status: "concluido" };
}
