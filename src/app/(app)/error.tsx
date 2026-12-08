"use client";

import * as Sentry from "@sentry/nextjs";
import { RefreshCw, TriangleAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { Botao, BotaoLink, EstadoVazio } from "@/components/ui";
import { CONTROLADOR } from "@/lib/lgpd";

import Carregando from "./loading";

/**
 * A rede de segurança: o erro que nenhuma tela tratou.
 *
 * Antes dela, uma falha inesperada caía na página padrão do Next, em inglês e
 * sem caminho de volta. A mensagem original NÃO aparece aqui de propósito —
 * em produção o Next já a esconde (pode ter detalhe do banco), e o que serve a
 * quem está usando é saber que nada se perdeu e o que fazer agora.
 *
 * O código (`digest`) vai junto, pequeno, para o suporte achar o erro no log.
 *
 * Antes de mostrar o erro, pergunta ao servidor se a pessoa ainda pode estar
 * aqui. A sessão que venceu, ou a assinatura que deixou de estar em dia, com a
 * guia aberta: o layout manda para `/entrar` ou `/assinatura`, mas no clique
 * (navegação do React) a página roda junto e lança a recusa antes, e o que
 * chega aqui é um erro sem mensagem, só com o `digest` (ver `inicioDa`, em
 * `lib/sessao.ts`). Não é defeito: vai para onde o layout mandaria, sem
 * alarme no Sentry. Enquanto pergunta, fica o esqueleto do carregamento.
 */
export default function ErroInesperado({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  // O erro já conferido: o "Tentar de novo" que falha traz um erro novo, e a
  // pergunta se repete.
  const [conferido, setConferido] = useState<Error | null>(null);
  const router = useRouter();

  useEffect(() => {
    let valendo = true;

    destinoSemAcesso().then((destino) => {
      if (!valendo) return;
      if (destino) {
        // Pelo `router`, como o redirecionamento do layout faria — e não por
        // carregamento completo: descarregar a página é, para `GuardaDaAba`,
        // fechar a guia, e quem pagasse a mensalidade e voltasse cairia no login.
        router.replace(destino);
        return;
      }
      // A tela apanhou o erro, e o Sentry não o veria sozinho (`instrumentation-client.ts`).
      Sentry.captureException(error);
      console.error(error);
      setConferido(error);
    });

    return () => {
      valendo = false;
    };
  }, [error, router]);

  if (conferido !== error) return <Carregando />;

  return (
    <div className="py-10">
      <EstadoVazio
        icone={TriangleAlert}
        titulo="Esta tela não carregou"
        acao={
          <div className="flex flex-wrap justify-center gap-2">
            <Botao icone={RefreshCw} onClick={() => retry()}>
              Tentar de novo
            </Botao>
            <BotaoLink href="/" variante="secundaria">
              Ir para o Painel
            </BotaoLink>
          </div>
        }
      >
        Algo deu errado do nosso lado, e o que já estava salvo continua salvo. Tente de novo em
        instantes; se continuar acontecendo, escreva para{" "}
        <a href={`mailto:${CONTROLADOR.email}`} className="text-carimbo underline underline-offset-4">
          {CONTROLADOR.email}
        </a>
        {error.digest ? (
          <>
            {" "}
            e informe o código <span className="font-mono text-tinta">{error.digest}</span>
          </>
        ) : null}
        .
      </EstadoVazio>
    </div>
  );
}

/**
 * `/entrar` ou `/assinatura` quando a pessoa não pode mais estar no sistema;
 * `null` quando pode (o erro é de verdade) ou quando não deu para perguntar —
 * sem rede, o erro aparece como sempre.
 */
async function destinoSemAcesso(): Promise<"/entrar" | "/assinatura" | null> {
  try {
    const resposta = await fetch("/api/sessao", { cache: "no-store" });
    if (!resposta.ok) return null;
    const { destino } = (await resposta.json()) as { destino?: unknown };
    return destino === "/entrar" || destino === "/assinatura" ? destino : null;
  } catch {
    return null;
  }
}
