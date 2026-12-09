import { baixarPdfDaNfse } from "@/lib/nuvem-fiscal";

import { SEM_RESPOSTA, nomeDoArquivo, notaDoArquivo } from "../../arquivo";

/**
 * O PDF da nota (o DANFSe), buscado no Nuvem Fiscal a cada pedido: ele é
 * gerado lá, a partir do XML autorizado, e não precisa morar aqui.
 */
export async function GET(requisicao: Request, { params }: { params: Promise<{ id: string }> }) {
  const resultado = await notaDoArquivo((await params).id);
  if ("erro" in resultado) return resultado.erro;
  const { nota } = resultado;

  let pdf: Buffer;
  try {
    pdf = await baixarPdfDaNfse(nota.idProvedor!);
  } catch (erro) {
    console.error("[nota-fiscal] PDF", erro);
    return SEM_RESPOSTA();
  }

  const abrir = new URL(requisicao.url).searchParams.has("abrir");
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${abrir ? "inline" : "attachment"}; filename="${nomeDoArquivo(nota)}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
