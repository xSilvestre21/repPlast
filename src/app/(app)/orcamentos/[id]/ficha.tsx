"use client";

/**
 * As condições da proposta e o desfecho dela.
 *
 * Fica numa seção só porque é o que se relê antes de mandar: a quem é
 * dirigida, até quando vale, como se paga, e o texto de condições que a
 * indústria costuma exigir no rodapé.
 */

import Link from "next/link";
import {
  Ban,
  Check,
  CircleCheck,
  FileSignature,
  Handshake,
  PackagePlus,
  RotateCcw,
  ScrollText,
  ThumbsDown,
  Timer,
  UserRoundPlus,
  X,
} from "lucide-react";
import { useActionState, useState } from "react";

import { AcaoComRecusa } from "@/components/acao-com-recusa";
import { CampoData } from "@/components/campo-data";
import { ErroGeral, Formulario } from "@/components/formulario";
import {
  AreaTexto,
  Botao,
  BotaoLink,
  Campo,
  SecaoCartao,
} from "@/components/ui";
import { LIMITE_DO_MOTIVO } from "@/lib/motivo";

import type { EstadoFormulario } from "../acoes";

/**
 * Uma ação de desfecho que pode ser recusada — "a proposta ainda não tem
 * itens". A recusa aparece embaixo do botão (`AcaoComRecusa`).
 */
type AcaoDeStatus = (estado: EstadoFormulario, formData: FormData) => Promise<EstadoFormulario>;

export type ValoresProposta = {
  attn: string;
  /** "AAAA-MM-DD", como o input date espera. */
  validoAte: string;
  prazoPagamento: string;
  vendedor: string;
  cidade: string;
  observacoes: string;
};

/** Já formatada no servidor: o fuso de quem lê não muda quando foi editado. */
export type EdicaoRegistrada = { id: string; quem: string; quando: string };

export function FichaProposta({
  valores,
  editavel,
  fechada,
  edicoes,
  salvar,
}: {
  valores: ValoresProposta;
  editavel: boolean;
  /** Aceita, recusada ou vencida — não volta a ser editável por um botão. */
  fechada: boolean;
  edicoes: EdicaoRegistrada[];
  salvar: (estado: EstadoFormulario, formData: FormData) => Promise<EstadoFormulario>;
}) {
  const [estado, enviar, salvando] = useActionState(salvar, {});

  return (
    <SecaoCartao
      icone={FileSignature}
      tom="pessego"
      titulo="A proposta"
      descricao={
        editavel
          ? "Sai tudo impresso no PDF que o cliente recebe."
          : fechada
            ? "Proposta fechada: o que o cliente recebeu não muda mais."
            : "Em leitura. Para mexer em qualquer coisa, use Editar no alto da página."
      }
    >
      <Formulario estado={estado} action={enviar} className={`space-y-4 ${editavel ? "" : "somente-leitura"}`}>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Campo
            name="attn"
            rotulo="Aos cuidados de"
            disabled={!editavel}
            dica="A pessoa no cliente. Sai abaixo do nome da empresa."
            placeholder="Ex.: Sr. João"
            defaultValue={valores.attn}
          />
          <CampoData
            name="validoAte"
            rotulo="Válido até"
            disabled={!editavel}
            dica="Não vence sozinho — quem fecha é você."
            defaultValue={valores.validoAte}
          />
          <Campo
            name="prazoPagamento"
            rotulo="Prazo de pagamento"
            disabled={!editavel}
            placeholder="Ex.: 28/35/42"
            defaultValue={valores.prazoPagamento}
          />
          <Campo
            name="vendedor"
            rotulo="Vendedor"
            disabled={!editavel}
            dica="Assina a proposta no rodapé."
            defaultValue={valores.vendedor}
          />
          <Campo
            name="cidade"
            rotulo="Cidade"
            disabled={!editavel}
            dica="Abre o cabeçalho, antes da data. Vem da sua ficha em Configurações."
            placeholder="Sua cidade"
            defaultValue={valores.cidade}
          />
        </div>

        <label className="block">
          <span className="rotulo block mb-1.5 text-tinta-2">Condições</span>
          <AreaTexto
            name="observacoes"
            rows={6}
            disabled={!editavel}
            defaultValue={valores.observacoes}
            placeholder={"Ex.:\nICMS: 18% (incluso no preço acima)\nFrete: CIF\nPrazo de entrega: 15 dias úteis"}
          />
        </label>

        {editavel && (
          <div className="space-y-3">
            <ErroGeral />
            <div className="flex justify-end">
              <Botao type="submit" variante="secundaria" carregando={salvando}>
                {salvando ? "Salvando…" : "Salvar e voltar"}
              </Botao>
            </div>
          </div>
        )}
      </Formulario>

      {edicoes.length > 0 && (
        <div className="mt-5 pt-4 border-t border-filete">
          <h3 className="rotulo text-tinta-3 mb-2">Editada depois de pronta</h3>
          <ul className="space-y-1">
            {edicoes.map((edicao) => (
              <li key={edicao.id} className="text-mini text-tinta-2">
                {edicao.quem} · <span className="numerico">{edicao.quando}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </SecaoCartao>
  );
}

/**
 * O desfecho, no alto da proposta.
 *
 * Aceitar, recusar e vencer são as três saídas, e nenhuma acontece sozinha —
 * nem a de vencer. A data de validade é o que foi prometido; se o preço segue
 * de pé depois dela, quem sabe é quem negociou.
 *
 * Aceitar é o que faz a proposta virar pedido, e por isso é um clique só:
 * "Aceitar e gerar pedido" marca a proposta como aceita, cria o pedido com os
 * mesmos itens e preços e abre ele. Antes eram dois botões no pé da página
 * ("Cliente aceitou", e só depois "Virar pedido"), e quem não rolava até lá não
 * sabia que o pedido saía dali.
 *
 * Enquanto a proposta espera resposta, o cartão é o marcado da tela — é nele que
 * o olho pousa primeiro. Fechada, ele vira um registro do que aconteceu.
 */
export function DesfechoProposta({
  status,
  temItens,
  viraPedido,
  pedidos,
  motivoRecusa,
  aceitar,
  recusar,
  vencer,
  reabrir,
  virarPedido,
  salvarMotivo,
}: {
  status: string;
  temItens: boolean;
  /** Cliente cadastrado e todo item é produto dele. Ver `PendenciasDoPedido`. */
  viraPedido: boolean;
  /** Os pedidos que já nasceram desta proposta. */
  pedidos: { id: string; numero: number }[];
  motivoRecusa: string;
  aceitar: AcaoDeStatus;
  recusar: AcaoDeStatus;
  vencer: AcaoDeStatus;
  reabrir: AcaoDeStatus;
  virarPedido: AcaoDeStatus;
  salvarMotivo: (formData: FormData) => void | Promise<void>;
}) {
  /*
   * Recusar é de dois tempos: o clique abre o campo do motivo, e é o segundo
   * botão que fecha a proposta. O motivo se sabe JUSTO nesse instante — quem
   * acabou de ouvir do cliente é quem consegue escrever "fecharam com a
   * concorrência", e perguntar depois é perguntar quando já esqueceu.
   */
  const [recusando, setRecusando] = useState(false);

  const reabrirProposta = (
    <AcaoComRecusa acao={reabrir} alinhamento="inicio" className="self-center">
      <Botao type="submit" variante="secundaria" tamanho="compacto" icone={RotateCcw}>
        Reabrir a proposta
      </Botao>
    </AcaoComRecusa>
  );

  if (status === "ABERTO") {
    const descricao = !temItens
      ? "Quando o cliente aceitar, é daqui que sai o pedido. Lance os itens primeiro: o pedido leva os itens desta proposta."
      : viraPedido
        ? "Aceitar gera o pedido na hora, com os mesmos itens e preços desta proposta, e abre ele para você conferir e enviar à indústria."
        : "Aceitar marca a proposta como aceita. O pedido sai depois de cadastrar o cliente e os produtos dele — veja “Esta proposta não vira pedido”, abaixo.";

    return (
      <SecaoCartao
        marcada={temItens}
        icone={Handshake}
        tom="menta"
        titulo="O cliente aceitou?"
        descricao={descricao}
      >
        {recusando ? (
          <AcaoComRecusa acao={recusar} alinhamento="inicio" className="w-full max-w-xl space-y-3">
            <Campo
              name="motivoRecusa"
              rotulo="Por que o cliente recusou?"
              placeholder="Ex.: Preço acima do concorrente, adiou a compra…"
              maxLength={LIMITE_DO_MOTIVO}
              autoFocus
              dica="Opcional. Fica visível na lista — é o que explica a proposta perdida meses depois."
            />
            <div className="flex flex-wrap items-center gap-3">
              <Botao type="submit" variante="secundaria" icone={ThumbsDown}>
                Marcar como recusada
              </Botao>
              <Botao type="button" variante="secundaria" tamanho="compacto" onClick={() => setRecusando(false)}>
                Voltar
              </Botao>
            </div>
          </AcaoComRecusa>
        ) : (
          <div className="flex flex-wrap items-start gap-3">
            {viraPedido ? (
              <AcaoComRecusa acao={virarPedido} alinhamento="inicio">
                <Botao type="submit" icone={ScrollText} disabled={!temItens}>
                  Aceitar e gerar pedido
                </Botao>
              </AcaoComRecusa>
            ) : (
              <AcaoComRecusa acao={aceitar} alinhamento="inicio">
                <Botao type="submit" icone={Check} disabled={!temItens}>
                  Cliente aceitou
                </Botao>
              </AcaoComRecusa>
            )}
            <Botao
              type="button"
              variante="secundaria"
              icone={ThumbsDown}
              onClick={() => setRecusando(true)}
            >
              Recusou
            </Botao>
            <AcaoComRecusa acao={vencer} alinhamento="inicio" className="self-center">
              <Botao type="submit" variante="secundaria" tamanho="compacto" icone={Timer}>
                Marcar como vencida
              </Botao>
            </AcaoComRecusa>
          </div>
        )}
      </SecaoCartao>
    );
  }

  if (status === "ACEITO") {
    // Aceita antes do pedido existir: a de antes desta tela, ou a de quem ainda
    // não era cliente e acabou de ser cadastrado. O pedido ainda é o próximo passo.
    if (pedidos.length === 0 && viraPedido) {
      return (
        <SecaoCartao
          marcada
          icone={CircleCheck}
          tom="menta"
          titulo="Aceita. Falta gerar o pedido"
          descricao="O pedido sai com os mesmos itens e preços desta proposta, e abre para você conferir e enviar à indústria."
        >
          <div className="flex flex-wrap items-start gap-3">
            <AcaoComRecusa acao={virarPedido} alinhamento="inicio">
              <Botao type="submit" icone={ScrollText} disabled={!temItens}>
                Gerar pedido
              </Botao>
            </AcaoComRecusa>
            {reabrirProposta}
          </div>
        </SecaoCartao>
      );
    }

    return (
      <SecaoCartao
        icone={CircleCheck}
        tom="menta"
        titulo={pedidos.length > 0 ? "Aceita e virou pedido" : "Aceita"}
        descricao={
          pedidos.length > 0
            ? undefined
            : "Ainda não vira pedido: falta cadastrar o cliente e os produtos dele — veja “Esta proposta não vira pedido”, abaixo."
        }
      >
        <div className="flex flex-wrap items-center gap-3">
          {pedidos.length > 0 && (
            <p className="text-corpo text-tinta-2 mr-auto">
              Virou{" "}
              {pedidos.map((p, i) => (
                <span key={p.id}>
                  {i > 0 && ", "}
                  <Link
                    href={`/pedidos/${p.id}`}
                    className="text-carimbo hover:underline numerico font-medium"
                  >
                    pedido #{p.numero}
                  </Link>
                </span>
              ))}
            </p>
          )}
          {pedidos.length > 0 && viraPedido && (
            <AcaoComRecusa acao={virarPedido} alinhamento="inicio">
              <Botao type="submit" variante="secundaria" icone={ScrollText} disabled={!temItens}>
                Gerar outro pedido
              </Botao>
            </AcaoComRecusa>
          )}
          {reabrirProposta}
        </div>
      </SecaoCartao>
    );
  }

  if (status === "RECUSADO") {
    return (
      <SecaoCartao icone={ThumbsDown} tom="pessego" titulo="Recusada">
        <div className="space-y-3">
          <form action={salvarMotivo} className="w-full max-w-xl space-y-3">
            <Campo
              name="motivoRecusa"
              rotulo="Por que o cliente recusou?"
              defaultValue={motivoRecusa}
              placeholder="Ex.: Preço acima do concorrente, adiou a compra…"
              maxLength={LIMITE_DO_MOTIVO}
              dica="Fica visível na lista de orçamentos."
            />
            <Botao type="submit" variante="secundaria" tamanho="compacto">
              Salvar motivo
            </Botao>
          </form>
          {reabrirProposta}
        </div>
      </SecaoCartao>
    );
  }

  return (
    <SecaoCartao
      icone={Timer}
      titulo="Vencida"
      descricao="Passou da validade sem resposta do cliente. Se ele voltar a querer, reabra a proposta."
    >
      {reabrirProposta}
    </SecaoCartao>
  );
}

/**
 * O que falta para a proposta poder virar pedido — dito antes, e não na hora.
 *
 * Proposta para quem ainda não é cliente NÃO vira pedido. O pedido leva razão
 * social, CNPJ e endereço à indústria, e cada linha dele é um produto do
 * cliente; a proposta avulsa não tem nenhum dos dois. O caminho existe e é este
 * cartão: cadastrar o cliente (pelo cadastro completo, que volta vinculado) e
 * depois os itens como produtos dele — um a um, pela tabela, ou todos de vez.
 */
export function PendenciasDoPedido({
  cadastrarClienteEm,
  cliente,
  itens,
  itensSemProduto,
  cadastrarTodos,
  podeCadastrar,
}: {
  cadastrarClienteEm: string;
  /** Apelido do cliente vinculado; nulo enquanto a proposta é avulsa. */
  cliente: string | null;
  itens: number;
  itensSemProduto: number;
  cadastrarTodos: (estado: EstadoFormulario, formData: FormData) => Promise<EstadoFormulario>;
  /** Cadastro é do administrador: o preposto vê o que falta, sem os botões. */
  podeCadastrar: boolean;
}) {
  const [estado, enviar, cadastrando] = useActionState(cadastrarTodos, {});

  return (
    <SecaoCartao
      icone={Ban}
      tom="pessego"
      titulo="Esta proposta não vira pedido"
      descricao={
        cliente
          ? `Falta cadastrar os itens como produtos da ${cliente}. Enquanto houver linha feita só de conta, a proposta vale para cotar, mas não gera pedido.`
          : "Ela é para quem ainda não é cliente, e os itens são conta, sem produto. Vale normalmente como proposta — número, itens e PDF —, mas só vira pedido depois de cadastrar o cliente e os produtos dele."
      }
    >
      <ol className="space-y-3 text-corpo">
        <li className="flex flex-wrap items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <Marca feito={cliente !== null} />
            {cliente ? (
              <>Cliente cadastrado: {cliente}</>
            ) : (
              <>1. Cadastrar o cliente, com razão social, CNPJ e endereço</>
            )}
          </span>
          {podeCadastrar && !cliente && (
            <BotaoLink href={cadastrarClienteEm} variante="secundaria" icone={UserRoundPlus}>
              Cadastrar cliente
            </BotaoLink>
          )}
        </li>

        <li className="flex flex-wrap items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <Marca feito={itens > 0 && itensSemProduto === 0} />
            <span>
              2. Cadastrar os itens como produtos dele
              <span className="text-tinta-3 numerico">
                {" "}
                — {itens - itensSemProduto} de {itens}
              </span>
            </span>
          </span>
          {podeCadastrar && cliente && itensSemProduto > 0 && (
            // A recusa ("na linha X falta a largura") fica embaixo do botão
            // que a provocou, e não no alto do cartão.
            <form action={enviar} className="flex flex-col items-end text-right">
              <Botao type="submit" variante="secundaria" icone={PackagePlus} carregando={cadastrando}>
                {cadastrando ? "Cadastrando…" : "Cadastrar todos os produtos"}
              </Botao>
              {estado.erro && (
                <p role="alert" className="surgir mt-1.5 max-w-sm text-mini text-perigo">
                  {estado.erro}
                </p>
              )}
            </form>
          )}
        </li>
      </ol>

      {podeCadastrar
        ? cliente &&
          itensSemProduto > 0 && (
            <p className="mt-3 text-mini text-tinta-3 leading-relaxed">
              Para completar código da indústria ou do cliente, use “cadastrar como produto” na
              linha do item — abre o Novo produto com a conta já preenchida.
            </p>
          )
        : (
            <p className="mt-3 text-mini text-tinta-3 leading-relaxed">
              Cliente e produtos quem cadastra é o escritório — peça ao administrador.
            </p>
          )}
    </SecaoCartao>
  );
}

function Marca({ feito }: { feito: boolean }) {
  return feito ? (
    <Check size={16} className="text-verde shrink-0" aria-label="feito" />
  ) : (
    <X size={16} className="text-perigo shrink-0" aria-label="falta" />
  );
}
