"use server";

/**
 * A nota fiscal de serviço (NFS-e) da comissão: o cadastro do escritório como
 * emitente, o certificado digital, e a emissão, a consulta e o cancelamento
 * de cada nota.
 *
 * Tudo só do administrador, e fora do plano Fornecedor (lá quem paga é o
 * cliente, e não há comissão a faturar). O RLS das duas tabelas fecha o resto.
 * As regras sem rede moram em `lib/nota-fiscal.ts`; a conversa com o provedor,
 * em `lib/nuvem-fiscal.ts`.
 */

import Decimal from "decimal.js";
import { revalidatePath } from "next/cache";

import { ehCompetencia } from "@/lib/adiamento";
import { corpoDoEmail } from "@/lib/assinatura-email";
import { consultarCep } from "@/lib/cep";
import { competenciaDe } from "@/lib/comissao";
import type { DbOrganizacao } from "@/lib/db";
import { cnpjValido, documentoSemPontuacao } from "@/lib/documento";
import { assinaturaEscolhida, contaParaEnvio } from "@/lib/conta-email";
import { enviarEmail } from "@/lib/email";
import { problemaNoEmail } from "@/lib/email-valido";
import { lerListaEmails, montarDestinatarios, problemaNoEnvio, type EstadoEnvio } from "@/lib/envio-pedido";
import { ErroDeCampo, ErroParaUsuario, falhou, type EstadoFormulario } from "@/lib/erro-formulario";
import { normalizarTelefone } from "@/lib/mascara";
import {
  CODIGO_SERVICO_PADRAO,
  DESCRICAO_MAXIMA,
  JUSTIFICATIVA_MAXIMA,
  JUSTIFICATIVA_MINIMA,
  MOTIVOS_DE_CANCELAMENTO,
  REGIMES,
  faltasDoTomador,
  listarFaltas,
  montarDps,
  motivoDasMensagens,
  regimeTributario,
  statusDoProvedor,
  type CodigoDeCancelamento,
  type RegimeFiscal,
} from "@/lib/nota-fiscal";
import { exigirNumero } from "@/lib/numero-br";
import {
  ErroNuvemFiscal,
  ambienteFiscal,
  baixarPdfDaNfse,
  baixarXmlDaNfse,
  buscarNfsePorReferencia,
  cancelarNfse,
  configurarNfse,
  consultarNfse,
  emitirNfse,
  enviarCertificado,
  notaFiscalConfigurada,
  salvarEmpresa,
  sincronizarNfse,
  type NfseNoProvedor,
} from "@/lib/nuvem-fiscal";
import { ehPlanoFornecedor } from "@/lib/planos";
import { escopoAtual, exigirAdmin } from "@/lib/sessao";

/** O estado de sempre mais o recado verde de "deu certo". */
export type EstadoNotaFiscal = EstadoFormulario & { ok?: string };

const DESLIGADA =
  "A emissão de nota fiscal não está ligada neste servidor. Escreva para o suporte do RepPlast pedindo para ativar.";

const SEM_CONTATO =
  "Não conseguimos falar com o serviço de notas fiscais agora. Tente de novo em alguns minutos — nada foi " +
  "alterado.";

const NOTA_SUMIU = "Esta nota não foi encontrada — recarregue a página.";

const DATA = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" });

/** O porteiro de todas as ações daqui: administrador, plano com comissão, servidor com a emissão ligada. */
async function escopoDaNota() {
  await exigirAdmin();
  const escopo = await escopoAtual();
  if (ehPlanoFornecedor(escopo.plano)) {
    throw new ErroParaUsuario(
      "No plano Fornecedor quem paga é o cliente, e a nota de comissão não se aplica. A nota do produto sai " +
        "pelo sistema da fábrica.",
    );
  }
  if (!notaFiscalConfigurada()) throw new ErroParaUsuario(DESLIGADA);
  return escopo;
}

function texto(formData: FormData, campo: string): string {
  const bruto = formData.get(campo);
  return typeof bruto === "string" ? bruto.trim() : "";
}

function exigirTexto(formData: FormData, campo: string, frase: string): string {
  const valor = texto(formData, campo);
  if (!valor) throw new ErroDeCampo(campo, frase);
  return valor;
}

/**
 * O provedor recusou o que mandamos (400/422): o detalhe dele, quando há, diz
 * o que corrigir. O resto (rede, credencial do RepPlast, 5xx) não é com quem
 * usa — vira a frase de "tente de novo", e o log já tem o detalhe.
 */
function recusaDoProvedor(erro: unknown, oQue: string): never {
  if (erro instanceof ErroNuvemFiscal && (erro.status === 400 || erro.status === 422)) {
    throw new ErroParaUsuario(
      erro.detalhe
        ? `O serviço de notas recusou ${oQue}: ${erro.detalhe}. Confira e tente de novo.`
        : `O serviço de notas recusou ${oQue}. Confira os dados e tente de novo.`,
    );
  }
  if (erro instanceof ErroNuvemFiscal || erro instanceof TypeError || (erro as Error)?.name === "TimeoutError") {
    console.error("[nota-fiscal]", erro);
    throw new ErroParaUsuario(SEM_CONTATO);
  }
  throw erro;
}

/** O código IBGE pelo CEP — a nota pede o município por ele. */
async function municipioDoCep(cep: string, quando: { inexistente: string; semResposta: string }) {
  const achado = await consultarCep(cep);
  if (achado === "inexistente") throw new ErroParaUsuario(quando.inexistente);
  if (achado === null || !/^\d{7}$/.test(achado.ibge)) throw new ErroParaUsuario(quando.semResposta);
  return achado;
}

/* -------------------------------------------------------------------------- */
/* O escritório como emitente                                                 */
/* -------------------------------------------------------------------------- */

function ehRegime(valor: string): valor is RegimeFiscal {
  return valor in REGIMES;
}

/**
 * Os dados do escritório na nota: o que vai para o cadastro da empresa no
 * Nuvem Fiscal e fica aqui para a tela e para cada nota.
 *
 * O provedor é atualizado ANTES do banco: se ele recusar, nada muda aqui, e a
 * tela não diz "configurado" de algo que não está.
 */
export async function salvarConfiguracaoFiscal(
  _estado: EstadoNotaFiscal,
  formData: FormData,
): Promise<EstadoNotaFiscal> {
  try {
    const { organizacaoId, db } = await escopoDaNota();

    const cnpj = documentoSemPontuacao(texto(formData, "cnpj"));
    if (!cnpj) throw new ErroDeCampo("cnpj", "Informe o CNPJ do escritório, como 12.345.678/0001-95.");
    if (!cnpjValido(cnpj)) {
      throw new ErroDeCampo(
        "cnpj",
        "Este CNPJ não confere — os dois últimos números não batem com os outros. Confira, como 12.345.678/0001-95.",
      );
    }
    const razaoSocial = exigirTexto(
      formData,
      "razaoSocial",
      "Informe a razão social do escritório, como está no cartão do CNPJ.",
    );
    const inscricaoMunicipal = texto(formData, "inscricaoMunicipal").replace(/[^\dA-Za-z]/g, "") || null;

    const email = exigirTexto(formData, "email", "Informe o e-mail do escritório, como financeiro@escritorio.com.br.");
    const problemaEmail = problemaNoEmail(email);
    if (problemaEmail) throw new ErroDeCampo("email", problemaEmail);
    const telefone = normalizarTelefone(texto(formData, "telefone"));

    const cep = texto(formData, "cep").replace(/\D/g, "");
    if (cep.length !== 8) throw new ErroDeCampo("cep", "Informe o CEP do escritório, com 8 números, como 12345-678.");
    const endereco = exigirTexto(formData, "endereco", "Informe a rua do escritório.");
    const numero = exigirTexto(formData, "numero", "Informe o número do endereço. Sem número? Escreva S/N.");
    const complemento = texto(formData, "complemento") || null;
    const bairro = exigirTexto(formData, "bairro", "Informe o bairro do escritório.");
    const municipio = exigirTexto(formData, "municipio", "Informe a cidade do escritório.");
    const uf = exigirTexto(formData, "uf", "Informe a UF, como SP.").toUpperCase();
    if (!/^[A-Z]{2}$/.test(uf)) throw new ErroDeCampo("uf", "A UF tem 2 letras, como SP.");

    const regime = texto(formData, "regime");
    if (!ehRegime(regime)) throw new ErroDeCampo("regime", "Escolha o regime tributário do escritório.");

    const codigoServico = texto(formData, "codigoServico").replace(/\D/g, "") || CODIGO_SERVICO_PADRAO;
    if (!/^\d{4}(\d{2})?$/.test(codigoServico)) {
      throw new ErroDeCampo(
        "codigoServico",
        "O código do serviço tem 6 números no padrão nacional (100901, representação comercial) ou 4 na " +
          "prefeitura que usa o próprio sistema (1009).",
      );
    }
    const aliquota = exigirNumero(formData, "aliquotaIss", "a alíquota do ISS", { min: 0, max: 5, exemplo: "2,5" });
    if (aliquota === 0) {
      throw new ErroDeCampo("aliquotaIss", "A alíquota do ISS fica entre 2% e 5%. Sem ela, deixe o campo vazio.");
    }

    const serie = texto(formData, "serie") || "1";
    if (!/^\d{1,5}$/.test(serie)) throw new ErroDeCampo("serie", "A série tem só números, como 1.");
    const proximoNumero = exigirNumero(formData, "proximoNumero", "o número da próxima nota", {
      min: 1,
      inteiro: true,
      exemplo: "1",
    });

    const achado = await municipioDoCep(cep, {
      inexistente: "Este CEP não existe. Confira o CEP do escritório, como 12345-678.",
      semResposta:
        "Não conseguimos achar o município deste CEP agora (a nota pede o código dele). Tente salvar de novo em " +
        "alguns minutos.",
    });

    const anterior = await db.configuracaoFiscal.findUnique({
      where: { organizacaoId },
      select: { cnpj: true },
    });

    try {
      await salvarEmpresa({
        cnpj,
        razaoSocial,
        inscricaoMunicipal,
        email,
        telefone: telefone?.replace(/\D/g, "") ?? null,
        endereco: {
          logradouro: endereco,
          numero,
          complemento,
          bairro,
          codigoMunicipio: achado.ibge,
          cidade: municipio,
          uf,
          cep,
        },
      });
      await configurarNfse(cnpj, regimeTributario(regime), { serie, proximoNumero });
    } catch (erro) {
      recusaDoProvedor(erro, "os dados do escritório");
    }

    const dados = {
      cnpj,
      razaoSocial,
      inscricaoMunicipal,
      email,
      telefone,
      cep,
      endereco,
      numero,
      complemento,
      bairro,
      municipio,
      uf,
      municipioIbge: achado.ibge,
      regime,
      codigoServico,
      aliquotaIss: aliquota === null ? null : aliquota.toFixed(2),
      serie,
    };
    await db.configuracaoFiscal.upsert({
      where: { organizacaoId },
      create: { organizacaoId, ...dados },
      // Outro CNPJ é outra empresa lá: o certificado mandado era da anterior.
      update: { ...dados, ...(anterior && anterior.cnpj !== cnpj && { certificadoValidoAte: null }) },
    });
  } catch (erro) {
    return falhou(erro, formData);
  }

  revalidatePath("/configuracoes");
  return { ok: "Dados da nota fiscal salvos." };
}

/** O tamanho de um .pfx de verdade é de poucos KB; isto recusa o arquivo errado sem mandá-lo. */
const CERTIFICADO_MAXIMO = 200 * 1024;

/**
 * Manda o certificado A1 ao Nuvem Fiscal. O arquivo e a senha atravessam
 * este servidor e não ficam em lugar nenhum dele — nem no banco, nem no log.
 */
export async function enviarCertificadoFiscal(
  _estado: EstadoNotaFiscal,
  formData: FormData,
): Promise<EstadoNotaFiscal> {
  let validoAte: Date;

  try {
    const { organizacaoId, db } = await escopoDaNota();

    const config = await db.configuracaoFiscal.findUnique({
      where: { organizacaoId },
      select: { cnpj: true },
    });
    if (!config) {
      throw new ErroParaUsuario("Salve os dados do escritório, logo acima, antes de mandar o certificado.");
    }

    const arquivo = formData.get("certificado");
    if (!(arquivo instanceof File) || arquivo.size === 0) {
      throw new ErroDeCampo("certificado", "Escolha o arquivo do certificado A1 (.pfx ou .p12).");
    }
    if (!/\.(pfx|p12)$/i.test(arquivo.name) || arquivo.size > CERTIFICADO_MAXIMO) {
      throw new ErroDeCampo(
        "certificado",
        "Este arquivo não é um certificado A1. Ele termina em .pfx ou .p12 — a certificadora manda junto com a senha.",
      );
    }
    const senha = typeof formData.get("senhaCertificado") === "string" ? String(formData.get("senhaCertificado")) : "";
    if (!senha) throw new ErroDeCampo("senhaCertificado", "Digite a senha do certificado.");

    let certificado;
    try {
      certificado = await enviarCertificado(config.cnpj, Buffer.from(await arquivo.arrayBuffer()), senha);
    } catch (erro) {
      if (erro instanceof ErroNuvemFiscal && (erro.status === 400 || erro.status === 422)) {
        throw /senha|password/i.test(erro.detalhe)
          ? new ErroDeCampo(
              "senhaCertificado",
              "O certificado não abriu com esta senha. Confira a senha (maiúsculas contam) e tente de novo.",
            )
          : new ErroDeCampo(
              "certificado",
              "O serviço de notas não conseguiu ler este certificado. Confira se é o A1 (.pfx) do escritório e se a " +
                "senha está certa.",
            );
      }
      recusaDoProvedor(erro, "o certificado");
    }

    if (certificado.cnpj && documentoSemPontuacao(certificado.cnpj) !== config.cnpj) {
      throw new ErroDeCampo(
        "certificado",
        `Este certificado é de outro CNPJ${certificado.nome ? ` (${certificado.nome})` : ""}. Mande o certificado ` +
          "do CNPJ que está nos dados do escritório.",
      );
    }
    if (certificado.validoAte.getTime() < Date.now()) {
      throw new ErroDeCampo(
        "certificado",
        `Este certificado venceu em ${DATA.format(certificado.validoAte)}. Renove com a certificadora e mande o novo.`,
      );
    }

    validoAte = certificado.validoAte;
    await db.configuracaoFiscal.update({ where: { organizacaoId }, data: { certificadoValidoAte: validoAte } });
  } catch (erro) {
    return falhou(erro, formData);
  }

  revalidatePath("/configuracoes");
  revalidatePath("/comissoes");
  return { ok: `Certificado recebido. Ele vale até ${DATA.format(validoAte)}.` };
}

/* -------------------------------------------------------------------------- */
/* A nota                                                                     */
/* -------------------------------------------------------------------------- */

const CANCELAMENTO_PENDENTE = "Cancelamento pedido — aguardando a resposta da prefeitura.";

/** O que a tela mostra embaixo da nota: por que foi recusada, ou como está o cancelamento pedido. */
function motivoDaResposta(status: ReturnType<typeof statusDoProvedor>, resposta: NfseNoProvedor): string | null {
  if (status === "RECUSADA") return motivoDasMensagens(resposta.mensagens) ?? "A prefeitura recusou a nota.";
  if (status !== "AUTORIZADA" || !resposta.cancelamento) return null;
  if (resposta.cancelamento.status === "pendente") return CANCELAMENTO_PENDENTE;
  if (resposta.cancelamento.status === "rejeitado" || resposta.cancelamento.status === "erro") {
    const motivo = motivoDasMensagens(resposta.cancelamento.mensagens);
    return `A prefeitura não aceitou o cancelamento${motivo ? `: ${motivo}` : "."}`;
  }
  return null;
}

/**
 * Grava o que o provedor disse da nota: o número quando autorizada (com o XML,
 * que fica guardado aqui), o motivo quando recusada, a data do cancelamento.
 */
async function aplicarResposta(db: DbOrganizacao, notaId: string, resposta: NfseNoProvedor) {
  const status = statusDoProvedor(resposta.status);
  let xml: Buffer | undefined;
  if (status === "AUTORIZADA") {
    // O XML pode ser baixado depois, pela rota do arquivo; falhar aqui não desfaz a nota.
    xml = await baixarXmlDaNfse(resposta.id).catch((erro) => {
      console.error("[nota-fiscal] XML da nota autorizada", erro);
      return undefined;
    });
  }

  await db.notaFiscal.update({
    where: { id: notaId },
    data: {
      idProvedor: resposta.id,
      status,
      numero: resposta.numero ?? null,
      codigoVerificacao: resposta.codigo_verificacao ?? null,
      linkUrl: resposta.link_url ?? null,
      emitidaEm: resposta.data_emissao ? new Date(resposta.data_emissao) : undefined,
      motivo: motivoDaResposta(status, resposta),
      ...(xml && { xml: new Uint8Array(xml) }),
      ...(status === "CANCELADA" && { canceladaEm: new Date() }),
    },
  });
  return status;
}

/** Espera a prefeitura responder: a maioria autoriza em poucos segundos. */
async function aguardarResposta(resposta: NfseNoProvedor): Promise<NfseNoProvedor> {
  let atual = resposta;
  for (let tentativa = 0; tentativa < 4 && atual.status === "processando"; tentativa++) {
    await new Promise((pronto) => setTimeout(pronto, 2000));
    atual = (await consultarNfse(atual.id)) ?? atual;
  }
  return atual;
}

/**
 * Emite a nota da comissão de uma indústria num mês.
 *
 * A nota é gravada "processando" ANTES de ir ao provedor, com o id dela como
 * referência lá: se a rede cair no meio, o "Atualizar" a acha pela referência,
 * em vez de alguém emitir de novo e a indústria receber duas.
 */
export async function emitirNotaDaComissao(
  fornecedorId: string,
  competencia: string,
  _estado: EstadoNotaFiscal,
  formData: FormData,
): Promise<EstadoNotaFiscal> {
  let resultado: EstadoNotaFiscal = {};

  try {
    const { organizacaoId, usuarioId, db } = await escopoDaNota();

    if (!ehCompetencia(competencia)) throw new ErroParaUsuario("Este mês não é válido. Recarregue a página.");
    if (competencia > competenciaDe(new Date())) {
      throw new ErroParaUsuario("A nota de um mês que ainda não começou não pode ser emitida.");
    }

    const config = await db.configuracaoFiscal.findUnique({ where: { organizacaoId } });
    if (!config) {
      throw new ErroParaUsuario(
        "Antes da primeira nota, preencha os dados do escritório em Configurações → Nota fiscal.",
      );
    }
    if (!config.certificadoValidoAte) {
      throw new ErroParaUsuario("Mande o certificado digital em Configurações → Nota fiscal antes de emitir.");
    }
    if (config.certificadoValidoAte.getTime() < Date.now()) {
      throw new ErroParaUsuario(
        `O certificado digital venceu em ${DATA.format(config.certificadoValidoAte)}. Renove com a certificadora ` +
          "e mande o novo em Configurações → Nota fiscal.",
      );
    }

    const industria = await db.fornecedor.findFirst({
      where: { id: fornecedorId, organizacaoId },
      select: {
        nome: true,
        razaoSocial: true,
        cnpj: true,
        email: true,
        cep: true,
        endereco: true,
        numero: true,
        complemento: true,
        bairro: true,
      },
    });
    if (!industria) {
      throw new ErroParaUsuario("Esta indústria não foi encontrada — ela pode ter sido excluída. Recarregue a página.");
    }
    // O bairro, na falta, vem do CEP (logo abaixo): as fichas que vieram do SICOV não têm.
    const faltas = faltasDoTomador(industria).filter((falta) => falta.campo !== "bairro");
    if (faltas.length > 0) {
      throw new ErroParaUsuario(
        `A nota sai em nome da ${industria.nome}, e falta ${listarFaltas(faltas)} no cadastro dela. Complete a ` +
          "ficha da indústria (Indústrias → Editar) e emita de novo.",
      );
    }

    const valor = exigirNumero(formData, "valor", "o valor da nota", {
      obrigatorio: true,
      min: 0,
      exemplo: "1.250,00",
    });
    if (valor === 0) throw new ErroDeCampo("valor", "O valor da nota precisa ser maior que zero.");
    const descricao = exigirTexto(
      formData,
      "descricao",
      "Escreva a descrição do serviço, como “Comissão sobre vendas de novembro”.",
    );
    if (descricao.length > DESCRICAO_MAXIMA) {
      throw new ErroDeCampo(
        "descricao",
        `A descrição passou de ${DESCRICAO_MAXIMA} caracteres, o máximo da nota. Encurte a lista de pedidos.`,
      );
    }

    const achado = await municipioDoCep(industria.cep!.replace(/\D/g, ""), {
      inexistente:
        `O CEP da ${industria.nome} (${industria.cep}) não existe. Corrija na ficha da indústria e emita de novo.`,
      semResposta:
        "Não conseguimos achar o município do CEP da indústria agora (a nota pede o código dele). Tente de novo em " +
        "alguns minutos.",
    });
    const bairro = industria.bairro?.trim() || achado.bairro.trim();
    if (!bairro) {
      throw new ErroParaUsuario(
        `A nota sai em nome da ${industria.nome}, e falta o bairro no cadastro dela (o CEP é da cidade inteira, ` +
          "sem bairro). Complete a ficha da indústria (Indústrias → Editar) e emita de novo.",
      );
    }

    const nota = await db.notaFiscal.create({
      data: {
        organizacaoId,
        fornecedorId,
        competencia,
        valor: new Decimal(valor).toFixed(2),
        descricao,
        ambiente: ambienteFiscal(),
        emitidaPorId: usuarioId,
      },
      select: { id: true },
    });

    const infDPS = montarDps(
      {
        cnpj: config.cnpj,
        codigoServico: config.codigoServico,
        aliquotaIss: config.aliquotaIss?.toString() ?? null,
      },
      { ...industria, bairro, municipioIbge: achado.ibge },
      { valor, descricao, competencia, emitidaEm: new Date() },
    );

    let resposta: NfseNoProvedor;
    try {
      resposta = await aguardarResposta(await emitirNfse(nota.id, infDPS));
    } catch (erro) {
      // Recusa dos dados: a nota fica registrada como recusada, com o motivo.
      if (erro instanceof ErroNuvemFiscal && (erro.status === 400 || erro.status === 422)) {
        await db.notaFiscal.update({
          where: { id: nota.id },
          data: { status: "RECUSADA", motivo: erro.detalhe || "O serviço de notas recusou os dados da nota." },
        });
        revalidatePath("/comissoes");
        throw new ErroParaUsuario(
          `A nota foi recusada${erro.detalhe ? `: ${erro.detalhe}` : "."} Corrija e emita de novo.`,
        );
      }
      // Rede ou provedor fora: não se sabe se chegou. Fica "processando", e o
      // "Atualizar" procura pela referência.
      console.error("[nota-fiscal] emissão sem resposta", erro);
      revalidatePath("/comissoes");
      throw new ErroParaUsuario(
        "O serviço de notas não respondeu a tempo. A nota ficou como “processando” — use “Atualizar” daqui a " +
          "alguns minutos para saber se ela saiu, antes de emitir outra.",
      );
    }

    const status = await aplicarResposta(db, nota.id, resposta);
    if (status === "RECUSADA") {
      resultado = {
        erro:
          `A prefeitura recusou a nota: ${motivoDasMensagens(resposta.mensagens) ?? "sem motivo informado"}. ` +
          "Corrija e emita de novo.",
      };
    } else if (status === "PROCESSANDO") {
      resultado = { ok: "A nota foi enviada e a prefeitura ainda está processando. Use “Atualizar” em instantes." };
    } else {
      resultado = { ok: `Nota fiscal ${resposta.numero ? `nº ${resposta.numero} ` : ""}autorizada.` };
    }
  } catch (erro) {
    return falhou(erro, formData);
  }

  revalidatePath("/comissoes");
  return resultado;
}

/**
 * Pergunta de novo como a nota está — para a que ficou "processando".
 *
 * Sem o id do provedor (o envio caiu antes da resposta), procura pela
 * referência. Ainda processando depois de 2 minutos, pede ao provedor que
 * pergunte à prefeitura (`sincronizar`).
 */
export async function atualizarNotaFiscal(
  notaId: string,
  _estado: EstadoNotaFiscal,
  _formData: FormData,
): Promise<EstadoNotaFiscal> {
  try {
    const { organizacaoId, db } = await escopoDaNota();
    const nota = await db.notaFiscal.findFirst({
      where: { id: notaId, organizacaoId },
      select: { id: true, idProvedor: true, criadoEm: true },
    });
    if (!nota) throw new ErroParaUsuario(NOTA_SUMIU);

    let resposta: NfseNoProvedor | null;
    try {
      if (nota.idProvedor) {
        resposta = await consultarNfse(nota.idProvedor);
        if (resposta?.status === "processando" && Date.now() - nota.criadoEm.getTime() > 2 * 60_000) {
          await sincronizarNfse(nota.idProvedor);
          resposta = await consultarNfse(nota.idProvedor);
        }
      } else {
        const config = await db.configuracaoFiscal.findUnique({ where: { organizacaoId }, select: { cnpj: true } });
        resposta = config ? await buscarNfsePorReferencia(config.cnpj, nota.id) : null;
      }
    } catch (erro) {
      recusaDoProvedor(erro, "a consulta");
    }

    if (!resposta) {
      // O envio não chegou: passados 10 minutos, a nota vira recusada e pode ser emitida de novo.
      if (Date.now() - nota.criadoEm.getTime() > 10 * 60_000) {
        await db.notaFiscal.update({
          where: { id: nota.id },
          data: { status: "RECUSADA", motivo: "O envio não chegou ao serviço de notas. Emita de novo." },
        });
      } else {
        throw new ErroParaUsuario("O serviço de notas ainda não tem esta nota. Tente de novo em alguns minutos.");
      }
    } else {
      await aplicarResposta(db, nota.id, resposta);
    }
  } catch (erro) {
    return falhou(erro);
  }

  revalidatePath("/comissoes");
  return {};
}

function ehCodigoDeCancelamento(valor: string): valor is CodigoDeCancelamento {
  return valor in MOTIVOS_DE_CANCELAMENTO;
}

/**
 * Cancela uma nota autorizada. A prefeitura pode aceitar na hora, deixar
 * pendente (a tela oferece "Atualizar") ou recusar — o prazo para cancelar é
 * dela, e muda de cidade para cidade.
 */
export async function cancelarNotaFiscal(
  notaId: string,
  _estado: EstadoNotaFiscal,
  formData: FormData,
): Promise<EstadoNotaFiscal> {
  let resultado: EstadoNotaFiscal = {};

  try {
    const { organizacaoId, db } = await escopoDaNota();
    const nota = await db.notaFiscal.findFirst({
      where: { id: notaId, organizacaoId },
      select: { id: true, idProvedor: true, status: true },
    });
    if (!nota) throw new ErroParaUsuario(NOTA_SUMIU);
    if (nota.status !== "AUTORIZADA" || !nota.idProvedor) {
      throw new ErroParaUsuario("Só a nota autorizada pode ser cancelada. Recarregue a página.");
    }

    const codigo = texto(formData, "codigo");
    if (!ehCodigoDeCancelamento(codigo)) throw new ErroDeCampo("codigo", "Escolha o motivo do cancelamento.");
    const justificativa = texto(formData, "justificativa");
    if (justificativa.length < JUSTIFICATIVA_MINIMA || justificativa.length > JUSTIFICATIVA_MAXIMA) {
      throw new ErroDeCampo(
        "justificativa",
        `Explique o cancelamento em ${JUSTIFICATIVA_MINIMA} a ${JUSTIFICATIVA_MAXIMA} caracteres, como “Valor ` +
          "emitido errado, a indústria pagou menos”.",
      );
    }

    let cancelamento;
    try {
      cancelamento = await cancelarNfse(nota.idProvedor, codigo, justificativa);
    } catch (erro) {
      recusaDoProvedor(erro, "o cancelamento");
    }

    if (cancelamento.status === "rejeitado" || cancelamento.status === "erro") {
      const motivo = motivoDasMensagens(cancelamento.mensagens);
      await db.notaFiscal.update({ where: { id: nota.id }, data: { motivo } });
      throw new ErroParaUsuario(
        `A prefeitura não aceitou o cancelamento${motivo ? `: ${motivo}` : "."} Se o prazo de cancelar passou, ` +
          "fale com o contador sobre a nota de substituição.",
      );
    }

    const atual = await consultarNfse(nota.idProvedor).catch(() => null);
    if (atual && statusDoProvedor(atual.status) === "CANCELADA") {
      await aplicarResposta(db, nota.id, atual);
      resultado = { ok: "Nota cancelada." };
    } else {
      await db.notaFiscal.update({ where: { id: nota.id }, data: { motivo: CANCELAMENTO_PENDENTE } });
      resultado = { ok: "Cancelamento pedido. A prefeitura pode levar alguns minutos — use “Atualizar” para conferir." };
    }
  } catch (erro) {
    return falhou(erro, formData);
  }

  revalidatePath("/comissoes");
  return resultado;
}

/**
 * Manda o PDF e o XML da nota à indústria, da caixa de e-mail de quem envia —
 * o mesmo diálogo e as mesmas regras do envio do pedido (`lib/envio-pedido.ts`).
 * Os contatos têm de ser DESTA indústria; os digitados à mão não entram na
 * lista dela (a lista é para os pedidos).
 */
export async function enviarNotaPorEmail(
  notaId: string,
  _estado: EstadoEnvio,
  formData: FormData,
): Promise<EstadoEnvio> {
  let aviso: string | undefined;

  try {
    const { organizacaoId, usuarioId, db } = await escopoDaNota();
    const nota = await db.notaFiscal.findFirst({
      where: { id: notaId, organizacaoId },
      select: { id: true, idProvedor: true, status: true, numero: true, xml: true, fornecedorId: true },
    });
    if (!nota) throw new ErroParaUsuario(NOTA_SUMIU);
    if (nota.status !== "AUTORIZADA" || !nota.idProvedor) {
      throw new ErroParaUsuario("Só a nota autorizada pode ser enviada. Recarregue a página.");
    }

    const conta = await contaParaEnvio(db, usuarioId, String(formData.get("contaId") ?? ""));
    if (!conta) {
      throw new ErroDeCampo(
        "contaId",
        "Escolha de qual e-mail a nota sai. Se a lista estiver vazia, cadastre seu e-mail em Configurações.",
      );
    }

    const contatoIds = formData.getAll("contatoId").map(String);
    const contatos = contatoIds.length
      ? await db.contatoFornecedor.findMany({
          where: { id: { in: contatoIds }, fornecedorId: nota.fornecedorId },
          orderBy: { ordem: "asc" },
          select: { email: true },
        })
      : [];
    const avulsos = lerListaEmails(String(formData.get("emailsAvulsos") ?? ""));
    const { para, cc } = montarDestinatarios({
      contatos: contatos.map((c) => c.email),
      avulsos,
      copiaParaMim: formData.get("copiaParaMim") === "on" ? conta.email : null,
    });
    const assunto = String(formData.get("assunto") ?? "").trim();
    const corpo = String(formData.get("corpo") ?? "");
    const extras = formData.getAll("anexo").filter((a): a is File => a instanceof File && a.size > 0);

    let pdf: Buffer;
    let xml: Buffer;
    try {
      [pdf, xml] = await Promise.all([
        baixarPdfDaNfse(nota.idProvedor),
        nota.xml ? Promise.resolve(Buffer.from(nota.xml)) : baixarXmlDaNfse(nota.idProvedor),
      ]);
    } catch (erro) {
      recusaDoProvedor(erro, "o arquivo da nota");
    }
    const nome = `nfse-${nota.numero?.replace(/[^\dA-Za-z-]/g, "") || nota.id.slice(0, 8)}`;

    const problema = problemaNoEnvio({
      para,
      cc,
      assunto,
      anexos: [
        { nome: `${nome}.pdf`, tamanho: pdf.length },
        { nome: `${nome}.xml`, tamanho: xml.length },
        ...extras.map((a) => ({ nome: a.name, tamanho: a.size })),
      ],
      avulsos,
      faltaDestinatario: "Escolha ou digite pelo menos um e-mail da indústria",
    });
    if (problema) {
      throw problema.campo ? new ErroDeCampo(problema.campo, problema.erro) : new ErroParaUsuario(problema.erro);
    }

    const assinatura = await assinaturaEscolhida(db, usuarioId, conta.id, formData);
    const resultado = await enviarEmail({
      conta,
      para,
      cc,
      assunto,
      ...corpoDoEmail(corpo, assinatura),
      anexos: [
        { nome: `${nome}.pdf`, conteudo: pdf, tipo: "application/pdf" },
        { nome: `${nome}.xml`, conteudo: xml, tipo: "application/xml" },
        ...(await Promise.all(
          extras.map(async (a) => ({
            nome: a.name,
            conteudo: Buffer.from(await a.arrayBuffer()),
            tipo: a.type || undefined,
          })),
        )),
      ],
    });
    // `motivo` já vem em português e com o próximo passo (`explicarErro`).
    if (!resultado.enviado) throw new ErroParaUsuario(resultado.motivo);
    if (resultado.recusados.length > 0) {
      aviso =
        `Enviado, mas o servidor de e-mail recusou ${resultado.recusados.join(", ")}. ` +
        "Confira se esses endereços estão certos — quem foi recusado não recebeu.";
    }

    await db.contaEmail.updateMany({ where: { id: conta.id, usuarioId }, data: { testadaEm: new Date() } });
  } catch (erro) {
    return falhou(erro);
  }

  return { enviado: true, aviso };
}
