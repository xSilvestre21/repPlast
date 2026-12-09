"use client";

import { useActionState } from "react";

import { ClipboardList, MessageSquareText, Percent } from "lucide-react";

import { CampoData } from "@/components/campo-data";
import { ErroGeral, Formulario } from "@/components/formulario";
import { AreaTexto, Botao, Campo, SecaoCartao, Selecao } from "@/components/ui";

import type { EstadoFormulario } from "../acoes";

export type ValoresCabecalho = {
  pedidoDoCliente: string;
  prazoPagamento: string;
  prazoEntrega: string;
  tipoFrete: string;
  transportadora: string;
  vendedor: string;
  observacoes: string;
  ipiPercentual: string;
  comissaoPercentual: string;
  /** Com quem a comissão se divide; vazio é do escritório. */
  representanteId: string;
};

export function SecaoCabecalho({
  valores,
  editavel,
  emLeitura = false,
  acao,
  prepostos,
  amostra = false,
  planoFornecedor = false,
}: {
  valores: ValoresCabecalho;
  /**
   * Plano Fornecedor: o pedido é da própria empresa, a 100% — o campo da
   * comissão da indústria some (sem ele no envio, a ação deixa como está), e
   * a escolha de preposto vira a do vendedor.
   */
  planoFornecedor?: boolean;
  /**
   * Pedido de amostra: sem preço, não tem IPI nem comissão a ajustar, e o
   * cartão some. Sem os campos no envio, a ação deixa os percentuais como
   * estão, para voltarem inteiros se ele deixar de ser amostra.
   */
  amostra?: boolean;
  /**
   * Os prepostos que atendem o cliente. Sem eles o campo não aparece: para o
   * preposto, o pedido que ele lança é dele, e fora do plano Plus não há com
   * quem dividir.
   */
  prepostos?: { id: string; nome: string }[];
  editavel: boolean;
  /** Pedido aberto, mas pronto: dá para editar, só que clicando em Editar. */
  emLeitura?: boolean;
  acao: (estado: EstadoFormulario, formData: FormData) => Promise<EstadoFormulario>;
}) {
  const [estado, enviar, enviando] = useActionState(acao, {});

  return (
    <Formulario estado={estado} action={enviar} className={`space-y-5 ${editavel ? "" : "somente-leitura"}`}>

      <SecaoCartao
        icone={ClipboardList}
        titulo="Condições"
        descricao={
          emLeitura
            ? "Em leitura. Para mexer em qualquer coisa, use Editar no alto da página."
            : "Tudo daqui sai impresso no cabeçalho do pedido, menos a comissão."
        }
      >
        <fieldset disabled={!editavel} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Campo
            name="pedidoDoCliente"
            rotulo="Pedido do cliente"
            dica="O número da ordem de compra dele."
            defaultValue={valores.pedidoDoCliente}
          />
          <Campo
            name="prazoPagamento"
            rotulo="Prazo de pagamento"
            placeholder="Ex.: 28/35/42"
            defaultValue={valores.prazoPagamento}
          />
          <CampoData
            name="prazoEntrega"
            rotulo="Prazo de entrega"
            disabled={!editavel}
            defaultValue={valores.prazoEntrega}
          />

          {/*
            A `key` é o que segura o valor salvo. Depois de salvar, o React
            reinicia o formulário, e um <select> volta para a opção com que foi
            montado — não para o novo `defaultValue`. Sem ela, o frete aparecia
            como "Não informar" e o próximo salvamento apagava o que estava gravado.
          */}
          <Selecao
            key={valores.tipoFrete}
            name="tipoFrete"
            rotulo="Frete"
            defaultValue={valores.tipoFrete}
          >
            <option value="">Não informar</option>
            <option value="CIF">CIF — a indústria paga</option>
            <option value="FOB">FOB — o cliente paga</option>
          </Selecao>
          <Campo
            name="transportadora"
            rotulo="Transportadora"
            defaultValue={valores.transportadora}
          />
          <Campo
            name="vendedor"
            rotulo="Vendedor"
            dica="Assina o rodapé do PDF."
            defaultValue={valores.vendedor}
          />
        </fieldset>
      </SecaoCartao>

      {/*
        O interruptor "Cobrar IPI neste pedido" saiu daqui.

        Quem decide se uma linha tem IPI é a própria linha, na tabela de itens.
        Um pedido inteiro isento é um pedido com todas as linhas desmarcadas —
        e a coluna IPI de lá tem o atalho para fazer isso de uma vez. Manter o
        interruptor seria um segundo lugar decidindo a mesma coisa, capaz de
        zerar o IPI de uma linha marcada sem nada explicando o motivo.

        A ALÍQUOTA fica: ela é do pedido porque a indústria cobra uma só.
      */}
      {!amostra && (
      <SecaoCartao
        icone={Percent}
        titulo={planoFornecedor ? (prepostos ? "Imposto e vendedor" : "Imposto") : "Impostos e comissão"}
      >
        <fieldset disabled={!editavel} className="grid gap-4 sm:grid-cols-2 items-start">
          <Campo
            name="ipiPercentual"
            rotulo="IPI"
            sufixo="%"
            numero="decimal"
            dica={
              planoFornecedor
                ? "Veio do cadastro da empresa e ficou congelado aqui. Quem tem IPI é decidido item a item."
                : "Veio da indústria e ficou congelado aqui. Quem tem IPI é decidido item a item."
            }
            defaultValue={valores.ipiPercentual}
          />

          {!planoFornecedor && (
            <Campo
              name="comissaoPercentual"
              rotulo="Comissão"
              sufixo="%"
              numero="decimal"
              dica="Não sai no PDF. Vazio usa o percentual da indústria."
              defaultValue={valores.comissaoPercentual}
            />
          )}

          {prepostos && (
            <Selecao
              name="representanteId"
              rotulo={planoFornecedor ? "Vendedor do pedido" : "Dividir a comissão com"}
              dica={
                planoFornecedor
                  ? "Só os vendedores que atendem este cliente. A comissão dele sai deste pedido. Não sai no PDF."
                  : "Só os prepostos que atendem este cliente. Não sai no PDF."
              }
              defaultValue={valores.representanteId}
            >
              <option value="">{planoFornecedor ? "Nenhum — venda da empresa" : "Ninguém — fica com o escritório"}</option>
              {prepostos.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nome}
                </option>
              ))}
            </Selecao>
          )}
        </fieldset>
      </SecaoCartao>
      )}

      <SecaoCartao
        icone={MessageSquareText}
        titulo="Observações"
        descricao="Recados para a indústria. Vêm preenchidos com as observações do cliente."
      >
        {/* O título da seção diz o que é a caixa, mas só para quem vê; o
            leitor de tela, ao chegar nela, dizia só "caixa de texto". */}
        <label className="block">
          <span className="sr-only">Observações</span>
          <AreaTexto
            name="observacoes"
            rows={5}
            disabled={!editavel}
            defaultValue={valores.observacoes}
          />
        </label>
      </SecaoCartao>

      {editavel && (
        <div className="space-y-3">
          <ErroGeral />
          <div className="flex justify-end">
            <Botao type="submit" carregando={enviando}>
              {enviando ? "Salvando…" : "Salvar e voltar"}
            </Botao>
          </div>
        </div>
      )}
    </Formulario>
  );
}
