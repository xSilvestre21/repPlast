/**
 * O que as rotas do PDF e do XML da nota fazem igual: conferir a sessão (rota
 * de arquivo não passa pelo layout), exigir o administrador e achar a nota do
 * escritório. Devolve a nota ou a resposta de erro pronta.
 */

import "server-only";

import { dbParaOrganizacao } from "@/lib/db";
import { respostaDeErro, sessaoExpiradaNoArquivo } from "@/lib/resposta-de-erro";
import { sessaoComAcesso } from "@/lib/sessao";

export async function notaDoArquivo(id: string) {
  const sessao = await sessaoComAcesso();
  if (!sessao) return { erro: sessaoExpiradaNoArquivo() } as const;
  if (sessao.papel !== "ADMIN") {
    return {
      erro: respostaDeErro(
        403,
        "Só o administrador abre as notas fiscais",
        "A nota da comissão é do escritório. Peça o arquivo a quem administra o escritório.",
      ),
    } as const;
  }

  const db = dbParaOrganizacao(sessao.organizacaoId, { usuarioId: sessao.usuarioId, papel: sessao.papel });
  const nota = await db.notaFiscal.findFirst({
    where: { id, organizacaoId: sessao.organizacaoId },
    select: { id: true, idProvedor: true, status: true, numero: true, xml: true },
  });
  if (!nota || !nota.idProvedor || (nota.status !== "AUTORIZADA" && nota.status !== "CANCELADA")) {
    return {
      erro: respostaDeErro(
        404,
        "Nota não encontrada",
        "Esta nota não existe, ou ainda não foi autorizada pela prefeitura. Volte a Comissões e use “Atualizar”.",
      ),
    } as const;
  }
  return { nota, db } as const;
}

/** "nfse-123", ou o começo do id enquanto a prefeitura não deu o número. */
export function nomeDoArquivo(nota: { id: string; numero: string | null }): string {
  return `nfse-${nota.numero?.replace(/[^\dA-Za-z-]/g, "") || nota.id.slice(0, 8)}`;
}

export const SEM_RESPOSTA = respostaDeErro.bind(
  null,
  502,
  "O serviço de notas não respondeu",
  "Não conseguimos buscar o arquivo agora. Tente de novo em alguns minutos.",
);
