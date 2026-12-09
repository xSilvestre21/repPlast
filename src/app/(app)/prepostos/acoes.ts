"use server";

/**
 * Cadastro de prepostos — a seção que o plano Plus destrava. No plano
 * Fornecedor é a mesma seção, com outro nome: os vendedores da empresa.
 *
 * Toda ação daqui passa por `contextoAdmin()`, e isso é porteiro de aplicação,
 * não a garantia. A garantia é o banco: o RLS recusa usuário de outro
 * escritório, e um trigger recusa preposto em escritório sem equipe (ver
 * migrations `planos_papeis_e_representante`, `prepostos_e_permissao_de_industria`
 * e `regras_plano_fornecedor`).
 */

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { ErroAsaas } from "@/lib/asaas";
import { dbAdministrativo, type DbOrganizacao } from "@/lib/db";
import {
  ErroDeCampo,
  ErroParaUsuario,
  falhou,
  type EstadoFormulario as EstadoBase,
} from "@/lib/erro-formulario";
import { normalizarTelefone } from "@/lib/mascara";
import { exigirNumero } from "@/lib/numero-br";
import { reduzirNoTeste, subirMensalidade } from "@/lib/mensalidade";
import {
  type CodigoPlano,
  ehPlanoFornecedor,
  type NomesDaEquipe,
  nomesDaEquipe,
  PLANOS,
  temEquipe,
  valorMensal,
} from "@/lib/planos";
import { gerarHashSenha } from "@/lib/senha";
import { TAMANHO_MINIMO_SENHA } from "@/lib/senha-regras";
import { escopoAtual } from "@/lib/sessao";

/**
 * O estado de sempre: erro preso ao campo e o que foi digitado de volta — a
 * senha nunca volta.
 */
export type EstadoFormulario = EstadoBase;

const sumiu = (nomes: NomesDaEquipe) =>
  `Este ${nomes.um} não foi encontrado — ele pode ter sido removido em outra tela. ` +
  `Volte à lista de ${nomes.varios} e confira.`;

const SENHA_CURTA =
  `A senha precisa ter pelo menos ${TAMANHO_MINIMO_SENHA} caracteres. ` +
  "Misture letras e números para ficar mais difícil de adivinhar.";

/** A lista e a ficha do preposto — as duas mostram o que acabou de mudar. */
function revalidarPreposto(id: string) {
  revalidatePath("/prepostos");
  revalidatePath(`/prepostos/${id}`);
}

async function contextoAdmin() {
  const escopo = await escopoAtual();

  if (!escopo.ehAdmin) {
    const nomes = nomesDaEquipe(escopo.plano);
    throw new ErroParaUsuario(
      `Só quem administra o ${nomes.casa} cuida dos ${nomes.varios}. Peça a essa pessoa.`,
    );
  }
  if (!temEquipe(escopo.plano)) {
    throw new ErroParaUsuario(
      "Prepostos fazem parte do plano Max. Para trocar, use Configurações › Escritório › Plano e mensalidade.",
    );
  }

  return { ...escopo, nomes: nomesDaEquipe(escopo.plano) };
}

/**
 * Sobe a mensalidade no Asaas quando um preposto vai ficar ativo — inscrito
 * ou com o acesso devolvido.
 *
 * O Max cobre 3 prepostos; do quarto em diante cada um soma
 * `precoPrepostoExtra`, já na fatura em aberto. No Fornecedor, todo vendedor
 * soma — o preço é por pessoa. Roda ANTES de gravar: se o
 * Asaas recusar, o preposto não é criado nem reativado — melhor que um
 * preposto trabalhando sem estar na cobrança.
 *
 * Tirar o acesso não passa por aqui: a redução só vale depois que a fatura em
 * aberto for paga (`mensalidade.ts`). Escritório sem assinatura no Asaas (os
 * de antes da cobrança) não tem o que acertar.
 */
async function cobrarPrepostoAMais(db: DbOrganizacao, organizacaoId: string): Promise<void> {
  const [organizacao, ativos] = await Promise.all([
    db.organizacao.findUniqueOrThrow({
      where: { id: organizacaoId },
      select: { plano: true, asaasAssinaturaId: true, assinatura: true },
    }),
    db.usuario.count({ where: { organizacaoId, papel: "REPRESENTANTE", ativo: true } }),
  ]);

  if (!organizacao.asaasAssinaturaId) return;

  const depois = valorMensal(organizacao.plano, ativos + 1);
  if (depois.equals(valorMensal(organizacao.plano, ativos))) return;

  // Cancelada, ainda no mês pago: a assinatura do Asaas já foi removida, e o
  // preposto a mais não teria fatura onde entrar.
  if (organizacao.assinatura === "CANCELADA") {
    throw new ErroParaUsuario(recusaNaCancelada(organizacao.plano));
  }

  try {
    await subirMensalidade(organizacao.asaasAssinaturaId, depois);
  } catch (erro) {
    if (!(erro instanceof ErroAsaas)) throw erro;
    throw new ErroParaUsuario(
      ehPlanoFornecedor(organizacao.plano)
        ? "Cada vendedor soma uma pessoa na mensalidade, e não conseguimos acertar a mensalidade " +
            "agora. Nada foi alterado — tente de novo em alguns minutos."
        : `Com este, o escritório passa de ${PLANOS.PLUS.prepostosInclusos} prepostos ativos, e não ` +
            "conseguimos acertar a mensalidade agora. Nada foi alterado — tente de novo em alguns minutos.",
    );
  }
}

/** A assinatura cancelada não tem fatura onde a pessoa a mais entraria. */
function recusaNaCancelada(plano: CodigoPlano): string {
  if (ehPlanoFornecedor(plano)) {
    return (
      "A assinatura foi cancelada: até o fim do mês já pago, a empresa segue com os vendedores " +
      "ativos que já tem. Para ter mais, assine de novo quando o mês terminar."
    );
  }
  return (
    `A assinatura foi cancelada: até o fim do mês já pago, o escritório segue com até ` +
    `${PLANOS.PLUS.prepostosInclusos} prepostos ativos, os inclusos no Max. Para ter mais, assine de novo ` +
    "quando o mês terminar."
  );
}

function lerTexto(valor: FormDataEntryValue | null): string {
  return typeof valor === "string" ? valor.trim() : "";
}

/** Opcional: vazio vira `null`, e não string vazia no banco. */
function lerOpcional(valor: FormDataEntryValue | null): string | null {
  return lerTexto(valor) || null;
}

/**
 * Telefone normalizado aqui, e não só pela máscara do campo: o formulário
 * continua enviando por POST comum quando o JavaScript não roda.
 */
function lerTelefone(valor: FormDataEntryValue | null): string | null {
  return normalizarTelefone(lerTexto(valor));
}

/**
 * Fatia da comissão, em percentual DELA. Vazio vale zero — preposto sem acordo
 * ainda. No plano Fornecedor a comissão do pedido é a venda inteira (100%), e
 * a mesma fatia é o percentual da venda: 5 quer dizer 5% do valor dos produtos.
 */
function lerPercentual(formData: FormData, plano: CodigoPlano): string | null {
  const numero = exigirNumero(
    formData,
    "comissaoPercentualPadrao",
    ehPlanoFornecedor(plano) ? "o percentual da comissão sobre a venda" : "o percentual da comissão",
    { min: 0, max: 100, exemplo: ehPlanoFornecedor(plano) ? "5" : "50" },
  );
  return numero === null ? null : String(numero);
}

/** O nome é o único campo obrigatório da ficha. */
function exigirNome(formData: FormData, nomes: NomesDaEquipe): string {
  const nome = lerTexto(formData.get("nome"));
  if (!nome) {
    throw new ErroDeCampo("nome", `Informe o nome do ${nomes.um} — ele assina as propostas dele.`);
  }
  return nome;
}

/**
 * Regrava as indústrias que o preposto vê: exatamente as marcadas.
 *
 * O id que não é de uma indústria deste escritório é descartado em silêncio —
 * só chega assim um formulário adulterado, e o RLS recusaria a gravação de
 * todo jeito.
 *
 * No plano Fornecedor não há o que marcar: a indústria é uma só, a própria
 * empresa, e todo vendedor trabalha com ela. Marcá-la é o que deixa o banco
 * aceitar o pedido dele (`industria_marcada`) e mostrar os produtos.
 */
async function gravarIndustrias(
  db: DbOrganizacao,
  organizacaoId: string,
  usuarioId: string,
  formData: FormData,
  plano: CodigoPlano,
) {
  const marcadas = formData.getAll("fornecedorId").map(String);
  const validas = ehPlanoFornecedor(plano)
    ? await db.fornecedor.findMany({ where: { organizacaoId }, select: { id: true } })
    : marcadas.length === 0
      ? []
      : await db.fornecedor.findMany({
          where: { organizacaoId, id: { in: marcadas } },
          select: { id: true },
        });

  await db.fornecedorPreposto.deleteMany({ where: { usuarioId } });

  if (validas.length > 0) {
    await db.fornecedorPreposto.createMany({
      data: validas.map((f) => ({ fornecedorId: f.id, usuarioId })),
    });
  }
}

export async function inscreverPreposto(
  _estado: EstadoFormulario,
  formData: FormData,
): Promise<EstadoFormulario> {
  let destino: string;

  try {
    const { organizacaoId, db, plano, nomes } = await contextoAdmin();

    const nome = exigirNome(formData, nomes);
    const email = lerTexto(formData.get("email")).toLowerCase();
    const senha = lerTexto(formData.get("senha"));

    if (!email) {
      throw new ErroDeCampo("email", `Informe o e-mail do ${nomes.um} — é o login dele no sistema.`);
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new ErroDeCampo(
        "email",
        "Este e-mail parece incompleto. Confira se tem o @ e o final, como ana@exemplo.com.br.",
      );
    }

    const comissaoPercentualPadrao = lerPercentual(formData, plano);

    if (senha.length < TAMANHO_MINIMO_SENHA) throw new ErroDeCampo("senha", SENHA_CURTA);

    /*
     * O e-mail é único no sistema inteiro, não por escritório — é a chave do
     * login. Conferir antes rende mensagem legível em vez do erro cru do banco,
     * mas quem garante continua sendo o índice único.
     */
    const jaExiste = await dbAdministrativo().usuario.findUnique({
      where: { email },
      select: { id: true },
    });
    if (jaExiste) {
      throw new ErroDeCampo(
        "email",
        `Este e-mail já é o login de outra pessoa no sistema. Use outro e-mail para o ${nomes.um}.`,
      );
    }

    await cobrarPrepostoAMais(db, organizacaoId);

    const preposto = await db.usuario.create({
      data: {
        organizacaoId,
        nome,
        sobrenome: lerOpcional(formData.get("sobrenome")),
        email,
        telefone: lerTelefone(formData.get("telefone")),
        senhaHash: await gerarHashSenha(senha),
        // A inicial, que o administrador conhece: no primeiro acesso o sistema
        // sugere a troca, e daí em diante só o preposto troca.
        senhaProvisoria: true,
        papel: "REPRESENTANTE",
        comissaoPercentualPadrao,
      },
      select: { id: true },
    });

    await gravarIndustrias(db, organizacaoId, preposto.id, formData, plano);

    destino = `/prepostos/${preposto.id}`;
  } catch (erro) {
    return falhou(erro, formData);
  }

  // Como o cadastro de cliente: gravou, abre a ficha do que acabou de nascer.
  revalidatePath("/prepostos");
  redirect(destino);
}

export async function atualizarPreposto(
  id: string,
  _estado: EstadoFormulario,
  formData: FormData,
): Promise<EstadoFormulario> {
  try {
    const { organizacaoId, db, plano, nomes } = await contextoAdmin();

    const nome = exigirNome(formData, nomes);

    const { count } = await db.usuario.updateMany({
      where: { id, organizacaoId, papel: "REPRESENTANTE" },
      data: {
        nome,
        sobrenome: lerOpcional(formData.get("sobrenome")),
        telefone: lerTelefone(formData.get("telefone")),
        comissaoPercentualPadrao: lerPercentual(formData, plano),
      },
    });

    if (count === 0) throw new ErroParaUsuario(sumiu(nomes));

    await gravarIndustrias(db, organizacaoId, id, formData, plano);
  } catch (erro) {
    return falhou(erro, formData);
  }

  revalidarPreposto(id);
  // "Salvar e voltar": gravou, a ficha volta a ser leitura.
  redirect(`/prepostos/${id}`);
}

/**
 * Liga e desliga o acesso.
 *
 * Desativar, e não apagar: o preposto aparece em pedido, cliente e comissão de
 * meses fechados, e apagá-lo devolveria essa carteira ao escritório calada.
 * `sessaoAtual()` relê `ativo` a cada requisição, então o corte é imediato —
 * não espera o cookie dele vencer.
 */
async function gravarAlternarAtivoPreposto(id: string, _formData: FormData): Promise<void> {
  const { organizacaoId, db, nomes } = await contextoAdmin();

  const preposto = await db.usuario.findFirst({
    where: { id, organizacaoId, papel: "REPRESENTANTE" },
    select: { ativo: true },
  });

  if (!preposto) throw new ErroParaUsuario(sumiu(nomes));

  if (!preposto.ativo) await cobrarPrepostoAMais(db, organizacaoId);

  await db.usuario.updateMany({
    where: { id, organizacaoId, papel: "REPRESENTANTE" },
    data: { ativo: !preposto.ativo },
  });

  // Nos 7 dias grátis, tirar o acesso já baixa a primeira cobrança. Melhor
  // esforço: o acesso já mudou, e se o Asaas falhar a fatura paga acerta as
  // seguintes (`acertarDepoisDoPagamento`); o erro vai para o log e o Sentry.
  if (preposto.ativo) {
    await reduzirNoTeste(organizacaoId).catch((erro) => {
      console.error(`[asaas] não deu para baixar a mensalidade no teste de ${organizacaoId}:`, erro);
    });
  }

  revalidarPreposto(id);
}

/**
 * Regrava os clientes que o preposto atende: exatamente os marcados.
 *
 * Mexe só nos vínculos DESTE preposto — um cliente pode ser de vários, e
 * marcar aqui não tira o cliente de ninguém. O id que não é de cliente deste
 * escritório é descartado; o RLS recusaria o vínculo de todo jeito.
 *
 * Apaga só os vínculos que saem, em vez de apagar todos e gravar de novo: no
 * plano Fornecedor, perder o vínculo com o cliente que cadastrou tira do
 * vendedor também a autoria (trigger `cliente_deixa_o_autor`) — e salvar a
 * lista sem mexer num cliente não pode tirar dele o que é dele.
 */
export async function definirClientesDoPreposto(
  id: string,
  _estado: EstadoFormulario,
  formData: FormData,
): Promise<EstadoFormulario> {
  try {
    const { organizacaoId, db, nomes } = await contextoAdmin();

    const preposto = await db.usuario.count({
      where: { id, organizacaoId, papel: "REPRESENTANTE" },
    });
    if (preposto === 0) throw new ErroParaUsuario(sumiu(nomes));

    const marcados = formData.getAll("clienteId").map(String);
    const validos =
      marcados.length === 0
        ? []
        : await db.cliente.findMany({
            where: { organizacaoId, id: { in: marcados } },
            select: { id: true },
          });

    const ficam = validos.map((c) => c.id);
    await db.clientePreposto.deleteMany({ where: { usuarioId: id, clienteId: { notIn: ficam } } });

    if (ficam.length > 0) {
      await db.clientePreposto.createMany({
        data: ficam.map((clienteId) => ({ clienteId, usuarioId: id })),
        skipDuplicates: true,
      });
    }
  } catch (erro) {
    return falhou(erro, formData);
  }

  revalidarPreposto(id);
  revalidatePath("/clientes");
  redirect(`/prepostos/${id}`);
}

/** `gravarAlternarAtivoPreposto`, devolvendo a recusa para aparecer embaixo do botão clicado. */
export async function alternarAtivoPreposto(
  id: string,
  _estado: EstadoFormulario,
  _formData: FormData,
): Promise<EstadoFormulario> {
  try {
    await gravarAlternarAtivoPreposto(id, _formData);
  } catch (erro) {
    return falhou(erro);
  }
  return {};
}
