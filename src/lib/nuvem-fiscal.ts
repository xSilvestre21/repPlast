/**
 * Emissão da nota fiscal de serviço (NFS-e) pelo Nuvem Fiscal.
 *
 * Um `fetch` fino, como o do Asaas: são poucas chamadas. Uma conta só do
 * RepPlast atende todos os escritórios — cada um é uma "empresa" lá, achada
 * pelo CNPJ. O Nuvem Fiscal assina a nota com o certificado do escritório,
 * transmite à prefeitura (ou ao Sistema Nacional NFS-e) e devolve PDF e XML.
 *
 * O certificado digital vai direto para lá e não fica aqui: o RepPlast guarda
 * só até quando ele vale, para avisar antes de vencer.
 *
 * O contrato da API é o do OpenAPI do Nuvem Fiscal (`/nfse/dps`, `/empresas`).
 * Nenhuma mensagem de erro de HTTP chega à tela: quem chama recebe
 * `ErroNuvemFiscal` e troca por uma frase em português. O que chega é o motivo
 * da RECUSA da nota, que é da prefeitura e diz o que corrigir.
 */

import "server-only";

export type AmbienteFiscal = "homologacao" | "producao";

/** Um aviso da prefeitura ou do provedor sobre a nota. */
export interface MensagemFiscal {
  codigo?: string;
  descricao?: string;
  correcao?: string;
}

export class ErroNuvemFiscal extends Error {
  constructor(
    mensagem: string,
    readonly status?: number,
    /** O `error.message` do corpo, para quem chama decidir a frase (senha do certificado errada…). */
    readonly detalhe: string = "",
  ) {
    super(mensagem);
    this.name = "ErroNuvemFiscal";
  }
}

/** O servidor de login é o mesmo para o sandbox e a produção; muda o par de credenciais. */
const URL_DO_TOKEN = "https://auth.nuvemfiscal.com.br/oauth/token";
const ESCOPO = "empresa nfse";
const ESPERA_MS = 20_000;

function configuracao() {
  const url = process.env.NUVEM_FISCAL_URL?.trim().replace(/\/+$/, "");
  const clientId = process.env.NUVEM_FISCAL_CLIENT_ID?.trim();
  const clientSecret = process.env.NUVEM_FISCAL_CLIENT_SECRET?.trim();
  const ambiente = process.env.NUVEM_FISCAL_AMBIENTE?.trim();

  if (!url || !clientId || !clientSecret || !ambiente) {
    throw new ErroNuvemFiscal(
      "NUVEM_FISCAL_URL, NUVEM_FISCAL_CLIENT_ID, NUVEM_FISCAL_CLIENT_SECRET ou NUVEM_FISCAL_AMBIENTE " +
        "ausente no .env — sem elas a emissão de nota fica desligada.",
    );
  }
  if (ambiente !== "homologacao" && ambiente !== "producao") {
    throw new ErroNuvemFiscal('NUVEM_FISCAL_AMBIENTE precisa ser "homologacao" ou "producao".');
  }
  return { url, clientId, clientSecret, ambiente: ambiente as AmbienteFiscal };
}

/**
 * O Nuvem Fiscal de mentira (`nuvem-fiscal-simulado.ts`), para testar a tela no
 * PC sem conta nem certificado: `NUVEM_FISCAL_AMBIENTE="simulado"`, sozinha.
 * Nunca na produção — e a subida de lá recusa o valor (`lib/ambiente.ts`).
 */
export function emissaoSimulada(): boolean {
  return process.env.NODE_ENV !== "production" && process.env.NUVEM_FISCAL_AMBIENTE?.trim() === "simulado";
}

/* Import tardio: o simulador importa os tipos daqui, e na produção nem carrega. */
const simulador = () => import("./nuvem-fiscal-simulado");

/**
 * A emissão está ligada neste servidor? A tela pergunta antes de mostrar o
 * formulário — sem as variáveis, ele diria "configurado" e falharia no envio.
 * Sem log: a pergunta é feita a cada abertura de Configurações e Comissões.
 */
export function notaFiscalConfigurada(): boolean {
  if (emissaoSimulada()) return true;
  try {
    configuracao();
    return true;
  } catch {
    return false;
  }
}

/** Homologação (testes, sem valor fiscal) ou produção. A simulada conta como homologação. */
export function ambienteFiscal(): AmbienteFiscal {
  if (emissaoSimulada()) return "homologacao";
  return configuracao().ambiente;
}

/** A faixa vermelha das telas da nota, fora da produção. `null` quando a nota vale. */
export function avisoDoAmbienteFiscal(): string | null {
  if (emissaoSimulada()) {
    return "Modo simulado, só neste computador: nada vai ao Nuvem Fiscal nem à prefeitura, e a nota não vale nada.";
  }
  return ambienteFiscal() === "homologacao"
    ? "Ambiente de testes (homologação): as notas emitidas aqui não têm valor fiscal."
    : null;
}

/*
 * O token vale 30 dias; guardado na memória do processo, com 5 minutos de
 * folga. Um servidor reiniciado pede outro — é uma chamada a mais, só.
 */
let token: { valor: string; venceEm: number } | null = null;

async function tokenDeAcesso(): Promise<string> {
  if (token && token.venceEm > Date.now()) return token.valor;

  const { clientId, clientSecret } = configuracao();
  const resposta = await fetch(URL_DO_TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: clientId,
      client_secret: clientSecret,
      scope: ESCOPO,
    }),
    signal: AbortSignal.timeout(ESPERA_MS),
    cache: "no-store",
  });

  if (!resposta.ok) {
    const corpo = await resposta.text().catch(() => "");
    console.error(`[nuvem-fiscal] token → ${resposta.status}`, corpo);
    throw new ErroNuvemFiscal(`Nuvem Fiscal recusou as credenciais (${resposta.status})`, resposta.status);
  }

  const dados = (await resposta.json()) as { access_token: string; expires_in?: number };
  const segundos = Math.max(60, (dados.expires_in ?? 3600) - 300);
  token = { valor: dados.access_token, venceEm: Date.now() + segundos * 1000 };
  return token.valor;
}

type Metodo = "GET" | "POST" | "PUT";

/** O `error.message` do corpo de erro do Nuvem Fiscal, quando houver. */
function detalheDoErro(corpo: string): string {
  try {
    const json = JSON.parse(corpo) as { error?: { message?: string }; message?: string };
    return json.error?.message ?? json.message ?? "";
  } catch {
    return "";
  }
}

async function requisitar(
  metodo: Metodo,
  caminho: string,
  corpo: unknown,
  aceita: string,
  novaTentativa = true,
): Promise<Response | null> {
  const { url } = configuracao();

  const resposta = await fetch(`${url}${caminho}`, {
    method: metodo,
    headers: {
      Authorization: `Bearer ${await tokenDeAcesso()}`,
      Accept: aceita,
      "User-Agent": "RepPlast",
      ...(corpo !== undefined && { "Content-Type": "application/json" }),
    },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
    signal: AbortSignal.timeout(ESPERA_MS),
    cache: "no-store",
  });

  // O token pode ter sido revogado no painel antes de vencer: pede outro, uma vez.
  if (resposta.status === 401 && novaTentativa) {
    token = null;
    return requisitar(metodo, caminho, corpo, aceita, false);
  }
  if (resposta.status === 404) return null;
  if (!resposta.ok) {
    const texto = await resposta.text().catch(() => "");
    console.error(`[nuvem-fiscal] ${metodo} ${caminho} → ${resposta.status}`, texto);
    throw new ErroNuvemFiscal(
      `Nuvem Fiscal respondeu ${resposta.status} em ${metodo} ${caminho}`,
      resposta.status,
      detalheDoErro(texto),
    );
  }
  return resposta;
}

/** JSON, com o 404 virando `null` — a empresa que ainda não foi cadastrada, a nota que sumiu. */
async function chamarOuNada<T>(metodo: Metodo, caminho: string, corpo?: unknown): Promise<T | null> {
  const resposta = await requisitar(metodo, caminho, corpo, "application/json");
  if (!resposta) return null;
  const texto = await resposta.text();
  return (texto ? JSON.parse(texto) : {}) as T;
}

async function chamar<T>(metodo: Metodo, caminho: string, corpo?: unknown): Promise<T> {
  const resultado = await chamarOuNada<T>(metodo, caminho, corpo);
  if (resultado === null) {
    throw new ErroNuvemFiscal(`Nuvem Fiscal respondeu 404 em ${metodo} ${caminho}`, 404);
  }
  return resultado;
}

async function arquivo(caminho: string, aceita: string): Promise<Buffer> {
  const resposta = await requisitar("GET", caminho, undefined, aceita);
  if (!resposta) throw new ErroNuvemFiscal(`Nuvem Fiscal respondeu 404 em GET ${caminho}`, 404);
  return Buffer.from(await resposta.arrayBuffer());
}

/* -------------------------------------------------------------------------- */
/* O escritório como empresa emitente                                         */
/* -------------------------------------------------------------------------- */

export interface EmpresaEmitente {
  /** Sem pontuação. */
  cnpj: string;
  razaoSocial: string;
  inscricaoMunicipal: string | null;
  email: string;
  telefone: string | null;
  endereco: {
    logradouro: string;
    numero: string;
    complemento: string | null;
    bairro: string;
    /** Código IBGE do município. */
    codigoMunicipio: string;
    cidade: string;
    uf: string;
    /** Só os 8 dígitos. */
    cep: string;
  };
}

/** Cria a empresa no Nuvem Fiscal, ou atualiza a que já existe com o mesmo CNPJ. */
export async function salvarEmpresa(empresa: EmpresaEmitente): Promise<void> {
  if (emissaoSimulada()) return (await simulador()).salvarEmpresa(empresa);
  const corpo = {
    cpf_cnpj: empresa.cnpj,
    nome_razao_social: empresa.razaoSocial,
    inscricao_municipal: empresa.inscricaoMunicipal ?? undefined,
    email: empresa.email,
    fone: empresa.telefone ?? undefined,
    endereco: {
      logradouro: empresa.endereco.logradouro,
      numero: empresa.endereco.numero,
      complemento: empresa.endereco.complemento ?? undefined,
      bairro: empresa.endereco.bairro,
      codigo_municipio: empresa.endereco.codigoMunicipio,
      cidade: empresa.endereco.cidade,
      uf: empresa.endereco.uf,
      codigo_pais: "1058",
      pais: "Brasil",
      cep: empresa.endereco.cep,
    },
  };

  const existente = await chamarOuNada<unknown>("GET", `/empresas/${empresa.cnpj}`);
  if (existente) await chamar("PUT", `/empresas/${empresa.cnpj}`, corpo);
  else await chamar("POST", "/empresas", corpo);
}

/** A situação perante o Simples Nacional, nos códigos do padrão nacional. */
export interface RegimeDoEmitente {
  /** 1 não optante, 2 MEI, 3 ME/EPP. */
  opSimpNac: 1 | 2 | 3;
  /** Só para ME/EPP: 1 = tributos federais e ISS pelo Simples. */
  regApTribSN?: 1;
}

interface ConfigNfse {
  rps?: { lote?: number; serie?: string; numero?: number };
}

/**
 * Liga a NFS-e para a empresa, no ambiente deste servidor.
 *
 * A numeração das notas é do Nuvem Fiscal: informada uma vez, ele avança
 * sozinho. Salvar a configuração de novo NÃO pode voltar o número — repetir
 * um número já usado faz a prefeitura recusar a nota. Então o número só é
 * mandado quando a pessoa digita um (`proximoNumero`), ou na primeira vez.
 */
export async function configurarNfse(
  cnpj: string,
  regime: RegimeDoEmitente,
  numeracao: { serie: string; proximoNumero: number | null },
): Promise<void> {
  if (emissaoSimulada()) return (await simulador()).configurarNfse(cnpj, regime, numeracao);
  const atual = await chamarOuNada<ConfigNfse>("GET", `/empresas/${cnpj}/nfse`);
  const rps = {
    lote: atual?.rps?.lote ?? 1,
    serie: numeracao.serie,
    numero: numeracao.proximoNumero ?? atual?.rps?.numero ?? 1,
  };

  await chamar("PUT", `/empresas/${cnpj}/nfse`, {
    regTrib: { ...regime, regEspTrib: 0 },
    rps,
    ambiente: ambienteFiscal(),
  });
}

export interface CertificadoDoEmitente {
  validoAte: Date;
  /** O CNPJ que está DENTRO do certificado — o de outra empresa não assina as notas desta. */
  cnpj: string | null;
  nome: string | null;
}

/** Manda o certificado A1 (.pfx) e a senha. Nenhum dos dois fica no RepPlast. */
export async function enviarCertificado(
  cnpj: string,
  pfx: Buffer,
  senha: string,
): Promise<CertificadoDoEmitente> {
  if (emissaoSimulada()) return (await simulador()).enviarCertificado(cnpj, pfx, senha);
  const resposta = await chamar<{
    not_valid_after?: string;
    cpf_cnpj?: string;
    nome_razao_social?: string;
  }>("PUT", `/empresas/${cnpj}/certificado`, {
    certificado: pfx.toString("base64"),
    password: senha,
  });

  if (!resposta.not_valid_after) {
    throw new ErroNuvemFiscal("Nuvem Fiscal não devolveu a validade do certificado");
  }
  return {
    validoAte: new Date(resposta.not_valid_after),
    cnpj: resposta.cpf_cnpj ?? null,
    nome: resposta.nome_razao_social ?? null,
  };
}

/* -------------------------------------------------------------------------- */
/* A nota                                                                     */
/* -------------------------------------------------------------------------- */

export type SituacaoNoProvedor =
  | "processando"
  | "autorizada"
  | "negada"
  | "cancelada"
  | "substituida"
  | "erro";

export interface NfseNoProvedor {
  id: string;
  status: SituacaoNoProvedor;
  numero?: string;
  codigo_verificacao?: string;
  link_url?: string;
  data_emissao?: string;
  ambiente?: AmbienteFiscal;
  DPS?: { serie?: string; nDPS?: string };
  mensagens?: MensagemFiscal[];
  cancelamento?: {
    status?: "pendente" | "concluido" | "rejeitado" | "erro";
    mensagens?: MensagemFiscal[];
  };
}

/**
 * Manda a nota. `infDPS` vem pronto de `montarDps` (`lib/nota-fiscal.ts`).
 *
 * Provedor "padrao": o Nuvem Fiscal manda pelo sistema que a prefeitura do
 * escritório usa — o nacional, onde ela já aderiu, ou o próprio dela. A
 * `referencia` é o id da nota no RepPlast: um reenvio depois de queda de rede
 * não vira nota duplicada.
 */
export async function emitirNfse(referencia: string, infDPS: unknown): Promise<NfseNoProvedor> {
  if (emissaoSimulada()) return (await simulador()).emitirNfse(referencia, infDPS);
  return chamar<NfseNoProvedor>("POST", "/nfse/dps", {
    provedor: "padrao",
    ambiente: ambienteFiscal(),
    referencia,
    infDPS,
  });
}

/** Como a nota está agora. `null`: o provedor não a conhece. */
export async function consultarNfse(id: string): Promise<NfseNoProvedor | null> {
  if (emissaoSimulada()) return (await simulador()).consultarNfse(id);
  return chamarOuNada<NfseNoProvedor>("GET", `/nfse/${encodeURIComponent(id)}`);
}

/**
 * A nota pela `referencia` (o id dela no RepPlast). É como se acha a nota cujo
 * envio caiu antes da resposta: o provedor pode tê-la recebido, e mandar de
 * novo sem perguntar faria duas.
 */
export async function buscarNfsePorReferencia(cnpj: string, referencia: string): Promise<NfseNoProvedor | null> {
  if (emissaoSimulada()) return (await simulador()).buscarNfsePorReferencia(cnpj, referencia);
  const parametros = new URLSearchParams({
    cpf_cnpj: cnpj,
    ambiente: ambienteFiscal(),
    referencia,
    $top: "1",
  });
  const lista = await chamarOuNada<{ data?: NfseNoProvedor[] }>("GET", `/nfse?${parametros}`);
  return lista?.data?.[0] ?? null;
}

/**
 * Pergunta à prefeitura de novo — para a nota que ficou "processando" no
 * provedor mas já saiu (ou foi cancelada) lá.
 */
export async function sincronizarNfse(id: string): Promise<void> {
  if (emissaoSimulada()) return;
  await chamarOuNada("POST", `/nfse/${encodeURIComponent(id)}/sincronizar`, {});
}

export async function baixarPdfDaNfse(id: string): Promise<Buffer> {
  if (emissaoSimulada()) return (await simulador()).baixarPdfDaNfse(id);
  return arquivo(`/nfse/${encodeURIComponent(id)}/pdf`, "application/pdf");
}

export async function baixarXmlDaNfse(id: string): Promise<Buffer> {
  if (emissaoSimulada()) return (await simulador()).baixarXmlDaNfse(id);
  return arquivo(`/nfse/${encodeURIComponent(id)}/xml`, "application/xml");
}

/**
 * Pede o cancelamento. `codigo` é o do padrão nacional: 1 erro na emissão,
 * 2 serviço não prestado, 9 outros.
 */
export async function cancelarNfse(
  id: string,
  codigo: "1" | "2" | "9",
  motivo: string,
): Promise<NonNullable<NfseNoProvedor["cancelamento"]>> {
  if (emissaoSimulada()) return (await simulador()).cancelarNfse(id, codigo, motivo);
  return chamar("POST", `/nfse/${encodeURIComponent(id)}/cancelamento`, { codigo, motivo });
}
