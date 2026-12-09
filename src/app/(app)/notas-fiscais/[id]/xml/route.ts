import { baixarXmlDaNfse } from "@/lib/nuvem-fiscal";

import { SEM_RESPOSTA, nomeDoArquivo, notaDoArquivo } from "../../arquivo";

/**
 * O XML autorizado — o documento fiscal de verdade, que o contador pede.
 *
 * Sai do banco: é guardado na autorização. A nota cujo XML não veio naquela
 * hora (o provedor demorou) busca agora e guarda.
 */
export async function GET(_requisicao: Request, { params }: { params: Promise<{ id: string }> }) {
  const resultado = await notaDoArquivo((await params).id);
  if ("erro" in resultado) return resultado.erro;
  const { nota, db } = resultado;

  let xml: Uint8Array<ArrayBuffer>;
  if (nota.xml) {
    xml = nota.xml;
  } else {
    try {
      xml = new Uint8Array(await baixarXmlDaNfse(nota.idProvedor!));
    } catch (erro) {
      console.error("[nota-fiscal] XML", erro);
      return SEM_RESPOSTA();
    }
    await db.notaFiscal.update({ where: { id: nota.id }, data: { xml } });
  }

  return new Response(xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Content-Disposition": `attachment; filename="${nomeDoArquivo(nota)}.xml"`,
      "Cache-Control": "private, no-store",
    },
  });
}
