"use client";

/**
 * "Nota fiscal da comissão": o que o escritório precisa ter, e o caminho de
 * cada mês — do recebido em Comissões à nota na caixa da indústria.
 */

import Link from "next/link";

import { Onde, Quadro, Texto } from "../pecas";

const PASSOS = [
  {
    titulo: "Uma vez: os dados do escritório",
    texto:
      "CNPJ, razão social, inscrição municipal, endereço e regime tributário. O código do serviço já vem como " +
      "100901 (representação comercial) — confirme com o seu contador.",
  },
  {
    titulo: "Uma vez por ano: o certificado digital",
    texto:
      "O certificado A1 do escritório (o arquivo .pfx e a senha) assina as notas. Ele vai direto para o serviço " +
      "de notas e não fica guardado no RepPlast. Quando renovar, mande o novo.",
  },
  {
    titulo: "Todo mês: emitir a nota de cada indústria",
    texto:
      "Em Comissões, no cartão da indústria, o “Emitir nota” já traz o que ela pagou no mês e a lista dos " +
      "pedidos. Confira, mude se precisar, e emita. A prefeitura costuma responder em segundos.",
  },
  {
    titulo: "Depois: PDF, XML e e-mail",
    texto:
      "A nota autorizada fica na lista, com o PDF, o XML (o que o contador pede) e o “Enviar por e-mail”, que " +
      "manda os dois para os contatos da indústria.",
  },
];

export function NotaFiscal() {
  return (
    <div className="space-y-5">
      <Texto>
        O escritório de representação não emite a nota da mercadoria — essa é da indústria. O que ele emite é a nota
        de serviço da comissão, para cada indústria, normalmente uma por mês com a soma do que ela pagou.
      </Texto>

      <ol className="grid gap-4 sm:grid-cols-2">
        {PASSOS.map((passo, i) => (
          <li key={passo.titulo}>
            <Quadro className="h-full">
              <p className="text-realce font-semibold text-tinta">
                <span className="numerico text-tinta-3 mr-2">{i + 1}</span>
                {passo.titulo}
              </p>
              <p className="text-corpo text-tinta-2 mt-1.5">{passo.texto}</p>
            </Quadro>
          </li>
        ))}
      </ol>

      <ul className="space-y-1.5 text-corpo text-tinta-2 list-disc pl-5 max-w-2xl">
        <li>
          A nota sai em nome da indústria com o CNPJ, a razão social e o endereço da ficha dela. Faltando algum, o
          sistema avisa antes de emitir.
        </li>
        <li>
          Ficou “processando”? Use “Atualizar” depois de alguns minutos — e não emita outra antes de saber se a
          primeira saiu.
        </li>
        <li>
          Recusada, a nota mostra o motivo dado pela prefeitura. Corrija e emita de novo; a recusada não conta.
        </li>
        <li>
          Cancelar pede um motivo e vai para a prefeitura. O prazo para cancelar é dela, e muda de cidade para
          cidade.
        </li>
      </ul>

      <Onde>
        <Link href="/configuracoes#escritorio" className="underline underline-offset-2 hover:text-carimbo">
          Configurações → Escritório → Nota fiscal da comissão
        </Link>{" "}
        e{" "}
        <Link href="/comissoes" className="underline underline-offset-2 hover:text-carimbo">
          Comissões
        </Link>
      </Onde>
    </div>
  );
}
