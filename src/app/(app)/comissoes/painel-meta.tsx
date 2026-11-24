"use client";

import { PartyPopper, Pencil, Target, Wallet } from "lucide-react";
import { useActionState, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

import { CampoMoeda } from "@/components/campo-mascarado";
import {
  Barra,
  Botao,
  Cartao,
  EspacoDoRotulo,
  Placa,
  formatarMoeda,
} from "@/components/ui";
import { ErroGeral, Formulario } from "@/components/formulario";
import { escreverNumeroBr } from "@/lib/numero-br";

import type { EstadoFormulario } from "./acoes";

/** Quantidade de confetes. O suficiente para parecer festa sem pesar a página. */
const PECAS = 60;

/**
 * Papel picado nas cores da casa.
 *
 * Confete arco-íris seria a única coisa da tela desenhada por outra pessoa.
 * Aqui caem lascas das cores que o sistema já usa — o azul, o verde, o
 * amarelo do destaque e as duas cores de placa.
 *
 * Nenhuma delas é quase preta, de propósito: no tema escuro uma lasca preta
 * cai invisível, e o efeito perderia um sexto das peças sem ninguém entender
 * por quê.
 *
 * São os tokens, não os hex deles: escritas literalmente, as seis lascas
 * ficariam nas cores do tema claro caindo sobre o fundo do escuro.
 */
const CORES = [
  "var(--carimbo)",
  "var(--verde)",
  "var(--destaque)",
  "var(--placa-pessego-traco)",
  "var(--placa-lilas-traco)",
  "var(--tinta-3)",
];

export function PainelMeta({
  competencia,
  meta,
  nomeDoMes,
  herdadaDe,
  alcancado,
  progresso,
  batida,
  falta,
  nota,
  definirMeta,
}: {
  competencia: string;
  meta: string | null;
  /** "outubro de 2026" — o mês aberto na tela. */
  nomeDoMes: string;
  /** "agosto de 2026" quando a meta veio de um mês anterior; senão, nulo. */
  herdadaDe: string | null;
  alcancado: number;
  progresso: number | null;
  batida: boolean;
  falta: number | null;
  /** O que o número grande mede, quando não é o mesmo da caixa "Recebido". */
  nota?: string;
  definirMeta: (estado: EstadoFormulario, formData: FormData) => Promise<EstadoFormulario>;
}) {
  const [estado, enviar, salvando] = useActionState(definirMeta, {});
  const [editando, setEditando] = useState(false);

  /*
   * Salvou sem erro, fecha o formulário — na mesma renderização em que os
   * números novos chegam do servidor, para a barra já deslizar até o valor
   * novo. Antes nada fechava, e a meta nova só aparecia saindo da página.
   *
   * É o ajuste de estado durante a renderização que o React recomenda para
   * "reagir a uma prop nova", no lugar de um efeito com `setState`.
   */
  const [estadoVisto, setEstadoVisto] = useState(estado);
  if (estado !== estadoVisto) {
    setEstadoVisto(estado);
    if (!estado.erro) setEditando(false);
  }

  // Sem meta não há o que mostrar além do campo para criá-la.
  const comFormulario = editando || meta === null;

  return (
    <>
      <Comemoracao competencia={competencia} meta={meta} batida={batida} />

      <Cartao marcada className="p-6 sm:p-8 mb-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Placa icone={Wallet} tom="menta" pequena />
              {/* "Recebida": a meta daqui se mede pelo que já entrou. No painel
                  inicial ela se mede pelo previsto, e lá se chama "prevista". */}
              <span className="rotulo">Comissão recebida no mês</span>
            </div>
            <div className="text-cifra cifra numerico mt-2">
              {formatarMoeda(alcancado)}
            </div>
            {nota && <p className="text-corpo text-tinta-2 mt-1">{nota}</p>}
          </div>

          {!comFormulario && (
            <div className="text-right">
              <span className="rotulo inline-flex items-center gap-1.5">
                <Target size={12} aria-hidden="true" />
                Sua meta
              </span>
              <div className="numerico font-semibold text-medio">{formatarMoeda(meta)}</div>
              {/* A meta pode ter vindo de trás: ela vale do mês em que foi
                  definida em diante. Dizer de onde evita achar que este mês
                  tem uma meta própria. */}
              {herdadaDe && (
                <div className="text-mini text-tinta-3">desde {herdadaDe}</div>
              )}
              <Botao
                type="button"
                variante="secundaria"
                tamanho="compacto"
                icone={Pencil}
                onClick={() => setEditando(true)}
                className="mt-2"
              >
                Alterar meta
              </Botao>
            </div>
          )}
        </div>

        {/*
          A barra fica na tela enquanto a meta é editada: é isso que deixa ela
          deslizar do progresso antigo até o novo ao salvar, em vez de sumir e
          reaparecer crescendo do zero.
        */}
        {progresso !== null && (
          <div className="mt-5">
            <div className="flex justify-between text-corpo mb-2">
              {batida ? (
                <span className="flex items-center gap-2 font-medium">
                  <PartyPopper size={15} className="text-verde shrink-0" aria-hidden="true" />
                  <span>
                    Meta batida — e você já passou dela em{" "}
                    <strong className="numerico">
                      {formatarMoeda(alcancado - Number(meta))}
                    </strong>
                    .
                  </span>
                </span>
              ) : (
                <span className="text-tinta-2">
                  Faltam{" "}
                  <strong className="text-tinta numerico">{formatarMoeda(falta ?? 0)}</strong> de
                  recebimento para a sua meta
                </span>
              )}
              <span className="numerico text-tinta-2">{Math.round(progresso)}%</span>
            </div>

            <Barra progresso={progresso} tom={batida ? "verde" : "tinta"} />
          </div>
        )}

        {comFormulario && (
          <Formulario estado={estado} action={enviar} className="mt-5 space-y-4">
            {/*
              A dica mora FORA da linha. Dentro do campo, ela alongava o bloco
              para baixo e o `items-end` alinhava os botões pela base dela — o
              "Salvar meta" ficava abaixo da caixa e o "cancelar" solto no meio.
              Sem ela, a base da linha é a base da caixa.

              Alinhada pelo TOPO, com o espaço de um rótulo sobre os botões: o
              erro aparece embaixo da caixa, e pela base os botões desceriam
              junto com ele.
            */}
            <div>
              <div className="flex flex-wrap items-start gap-3">
                <CampoMoeda
                  name="meta"
                  rotulo={`Sua meta a partir de ${nomeDoMes}`}
                  placeholder="Ex.: 8.000,00"
                  // Com as duas casas: a máscara leria "20000" como centavos.
                  defaultValue={escreverNumeroBr(meta, 2, 2)}
                  aria-describedby="dica-meta"
                  className="flex-1 min-w-48"
                />

                {/* O par de sempre: a ação e, ao lado, o "voltar atrás" num
                    botão menor — como em recusar orçamento e cancelar pedido. */}
                <div>
                  <EspacoDoRotulo />
                  <div className="flex items-center gap-3 h-11">
                    <Botao type="submit" variante="secundaria" carregando={salvando}>
                      {salvando ? "Salvando…" : "Salvar meta"}
                    </Botao>

                    {meta !== null && (
                      <Botao
                        type="button"
                        variante="secundaria"
                        tamanho="compacto"
                        onClick={() => setEditando(false)}
                      >
                        Cancelar
                      </Botao>
                    )}
                  </div>
                </div>
              </div>

              <p id="dica-meta" className="text-mini text-tinta-3 mt-1.5">
                Vale para este mês e para os seguintes que não têm meta própria. Os meses
                anteriores guardam a meta que tinham. Deixe vazio para não acompanhar meta.
              </p>
            </div>

            <ErroGeral />
          </Formulario>
        )}
      </Cartao>
    </>
  );
}

/**
 * A festa.
 *
 * Dispara sempre que a meta PASSA a estar batida — no acerto que a fez bater,
 * ou ao trocar a meta por uma já alcançada. Não dispara de novo ao recarregar a
 * página com ela batida: ver o mesmo confete a cada visita vira incômodo. Mas
 * se o mês cai abaixo da meta (um acerto desfeito, um pedido cancelado) e volta
 * a bater, é notícia de novo, e comemora.
 *
 * Por isso o componente fica sempre montado, batida ou não: é ele que anota
 * "não batida" no navegador, para a próxima batida ser reconhecida como nova.
 * Antes ele só existia com a meta batida e anotava "já comemorou" para sempre —
 * bater, desfazer e bater de novo não comemorava, e parecia quebrado.
 *
 * O estado permanente de "meta batida" é dito pela própria apuração — o rótulo
 * e a barra ficam verdes o mês inteiro. O confete é só o instante.
 */
const memoria = new Map<string, string>();

/** O navegador, ou a memória da aba quando ele recusa guardar (aba anônima, cota cheia). */
function lerMarca(chave: string): string | null {
  try {
    return localStorage.getItem(chave);
  } catch {
    return memoria.get(chave) ?? null;
  }
}

function gravarMarca(chave: string, valor: string) {
  memoria.set(chave, valor);
  try {
    localStorage.setItem(chave, valor);
  } catch {}
}

/**
 * Chama `fazer` quando não houver janela aberta por cima da página.
 *
 * O confete fica abaixo de qualquer `<dialog>` aberto — a janela entra na
 * camada de topo do navegador, acima de todo `z-index`. No celular, o acerto
 * que bate a meta é salvo na folha que sobe de baixo, e o confete caía por trás
 * dela e do fundo escuro. Então espera a folha fechar.
 */
function semJanelaPorCima(fazer: () => void): () => void {
  const janela = document.querySelector("dialog[open]");
  if (!janela) {
    fazer();
    return () => {};
  }
  let cancelar = () => {};
  const aoFechar = () => {
    cancelar = semJanelaPorCima(fazer);
  };
  janela.addEventListener("close", aoFechar, { once: true });
  return () => {
    janela.removeEventListener("close", aoFechar);
    cancelar();
  };
}

/** Para o `useSyncExternalStore` que só pergunta "já estou no navegador?". */
const nadaAOuvir = () => () => {};

function Comemoracao({
  competencia,
  meta,
  batida,
}: {
  competencia: string;
  meta: string | null;
  batida: boolean;
}) {
  const confete = useRef<HTMLDivElement>(null);
  // O portal só existe no cliente: no servidor não há `document.body`.
  const noCliente = useSyncExternalStore(
    nadaAOuvir,
    () => true,
    () => false,
  );

  /*
   * O efeito só mexe no DOM — que é justamente para o que ele serve. Decidir
   * "comemorar ou não" depende do `localStorage`, que não existe no servidor;
   * resolver isso com `setState` dentro do efeito causaria render em cascata.
   * Mostrar e esconder um elemento já renderizado evita as duas coisas.
   */
  useEffect(() => {
    // Só com o confete já montado: senão a meta ficaria anotada como
    // comemorada sem ninguém ter visto a festa.
    if (!meta || !noCliente || !confete.current) return;
    const chave = `meta-batida:${competencia}:${meta}`;

    if (!batida) {
      gravarMarca(chave, "nao");
      return;
    }
    // A marca de antes desta versão: quem já comemorou esta meta não comemora
    // de novo só porque a chave mudou.
    const anterior = lerMarca(chave) ?? (lerMarca(`comemorou:${competencia}:${meta}`) === "sim" ? "sim" : null);
    if (anterior === "sim") return;
    gravarMarca(chave, "sim");

    const pecas = confete.current;
    let esconder: ReturnType<typeof setTimeout> | undefined;
    const cancelarEspera = semJanelaPorCima(() => {
      // As animações (re)começam quando o elemento deixa de estar oculto.
      pecas.hidden = false;
      esconder = setTimeout(() => {
        pecas.hidden = true;
      }, 5000);
    });

    return () => {
      cancelarEspera();
      clearTimeout(esconder);
    };
  }, [competencia, meta, batida, noCliente]);

  if (!noCliente) return null;

  /*
   * Direto no `<body>`, e não dentro da página: a página entra deslizando
   * (`viagem.ts`), e enquanto ela tem `translate` o `position: fixed` do
   * confete passa a valer em relação a ela, e não à tela — a festa ficava
   * presa na área da página.
   */
  return createPortal(
    <div ref={confete} hidden className="confete" aria-hidden="true">
      {Array.from({ length: PECAS }, (_, indice) => (
        <span
          key={indice}
          style={
            {
              left: `${(indice * 97) % 100}%`,
              background: CORES[indice % CORES.length],
              "--duracao": `${2.4 + ((indice * 13) % 18) / 10}s`,
              "--atraso": `${((indice * 29) % 20) / 10}s`,
              "--giro": `${((indice * 71) % 4) * 180 + 360}deg`,
            } as React.CSSProperties
          }
        />
      ))}
    </div>,
    document.body,
  );
}
