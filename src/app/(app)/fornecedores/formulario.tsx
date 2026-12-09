"use client";

import { BadgeCheck, Hash, MapPin, Percent, Phone } from "lucide-react";
import { useActionState } from "react";

import { CampoDocumento, CampoTelefone } from "@/components/campo-mascarado";
import { EnderecoPeloCep } from "@/components/endereco-pelo-cep";
import { ErroGeral, Formulario } from "@/components/formulario";
import { Botao, Campo, SecaoCartao } from "@/components/ui";

import type { EstadoFormulario } from "./acoes";
import { SecaoDadosPagamento } from "./dados-pagamento";
import type { ValoresFornecedor } from "./valores";

export function FormularioFornecedor({
  acao,
  valores,
  rotuloEnvio,
  editavel = true,
  podeEditar = true,
  empresaPropria = false,
}: {
  acao: (estado: EstadoFormulario, formData: FormData) => Promise<EstadoFormulario>;
  valores: ValoresFornecedor;
  rotuloEnvio: string;
  /** Ficha já gravada, aberta para leitura: tudo travado até clicar em Editar. */
  editavel?: boolean;
  /** Se quem lê tem o Editar — o preposto não tem, e a frase não o manda clicar nele. */
  podeEditar?: boolean;
  /**
   * Plano Fornecedor: a indústria é a própria empresa. O nome é o do escritório
   * (muda em Configurações), a comissão é a venda inteira e não aparece, e a
   * numeração é uma só para todos os vendedores.
   */
  empresaPropria?: boolean;
}) {
  const [estado, enviar, enviando] = useActionState(acao, {});

  return (
    <Formulario estado={estado} action={enviar} className="space-y-5">

      {/*
        Em leitura, o formulário inteiro trava de uma vez — mesmo recurso da
        ficha do cliente. Mexer exige clicar em Editar no alto da página.
      */}
      <fieldset disabled={!editavel} className="space-y-5 min-w-0">
        <SecaoCartao icone={BadgeCheck} titulo="Identificação">
          <div className="grid gap-4 sm:grid-cols-2">
            {empresaPropria ? (
              <Campo
                name="nome"
                rotulo="Nome da empresa"
                readOnly
                defaultValue={valores.nome}
                dica="É o nome da empresa no sistema. Muda em Configurações › Escritório, e o topo das telas muda junto."
                className="sm:col-span-2"
              />
            ) : (
              <Campo
                name="nome"
                rotulo="Nome da indústria"
                required
                defaultValue={valores.nome}
                placeholder="Ex.: EMBALAGENS ABC"
                className="sm:col-span-2"
              />
            )}
            <Campo
              name="razaoSocial"
              rotulo="Razão social"
              defaultValue={valores.razaoSocial}
            />
            <CampoDocumento name="cnpj" rotulo="CNPJ" defaultValue={valores.cnpj} />
          </div>
        </SecaoCartao>

        <SecaoCartao icone={MapPin} titulo="Endereço">
          <EnderecoPeloCep valores={valores} />
        </SecaoCartao>

        <SecaoCartao icone={Phone} titulo="Contato">
          <div className="grid gap-4 sm:grid-cols-2">
            <CampoTelefone name="telefone" rotulo="Telefone" defaultValue={valores.telefone} />
            <Campo
              name="email"
              rotulo="E-mail"
              type="email"
              dica="Com quem se fala na indústria. Quem recebe o pedido fica em Contatos para pedidos."
              defaultValue={valores.email}
            />
          </div>
        </SecaoCartao>
      </fieldset>

      {/* Fora do fieldset: ver `dados-pagamento.tsx`. */}
      <SecaoDadosPagamento pagamento={valores.pagamento} editavel={editavel} podeEditar={podeEditar} />

      <fieldset disabled={!editavel} className="space-y-5 min-w-0">
        <SecaoCartao
          icone={Percent}
          titulo="Condições comerciais"
          descricao="Valores usados no cálculo do pedido e da sua comissão."
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo
              name="ipiPercentual"
              rotulo="IPI"
              numero="decimal"
              sufixo="%"
              dica="Aplicado sobre o subtotal dos produtos."
              defaultValue={valores.ipiPercentual}
              placeholder="Ex.: 9,75"
            />
            {/* No plano Fornecedor a comissão do pedido é a venda inteira, e o
                percentual que importa é o de cada vendedor, na ficha dele. */}
            {!empresaPropria && (
              <Campo
                name="comissaoPercentual"
                rotulo="Comissão"
                numero="decimal"
                sufixo="%"
                dica="Cada pedido nasce com ele e pode ser ajustado enquanto estiver aberto."
                defaultValue={valores.comissaoPercentual}
                placeholder="Ex.: 3"
              />
            )}
            <Campo
              name="fatorKgPadrao"
              rotulo="Fator kg padrão"
              numero="decimal"
              dica="Apenas sugestão ao cadastrar produto. O valor que vale é o do produto."
              defaultValue={valores.fatorKgPadrao}
              placeholder="Ex.: 13,50"
            />
            <Campo
              name="diaFechamentoComissao"
              rotulo="Só paga a comissão após faturar até o dia"
              numero="inteiro"
              dica="Os pedidos novos já nascem com esse dia: o que vence ou é entregue até ele conta na comissão do mês seguinte. Em branco, conta no próprio mês. A exceção se troca no acerto do pedido."
              defaultValue={valores.diaFechamentoComissao}
              placeholder="Ex.: 30"
            />
          </div>
        </SecaoCartao>

        <SecaoCartao
          icone={Hash}
          titulo="Numeração de pedidos"
          descricao={
            empresaPropria
              ? "Uma sequência só, de todos os vendedores: cada pedido novo pega o número seguinte."
              : "Cada indústria tem a sua sequência; o mesmo número em outra não conflita."
          }
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo
              name="ultimoNumeroPedido"
              rotulo="Último pedido emitido"
              numero="inteiro"
              dica={
                valores.ultimoNumeroPedido === ""
                  ? "Vindo de outro sistema, informe o último pedido de lá. Em branco, o primeiro sai com o nº 1."
                  : `O próximo pedido ${empresaPropria ? "" : "desta indústria "}sai com o nº ${(Number(valores.ultimoNumeroPedido) + 1).toLocaleString("pt-BR")}.`
              }
              defaultValue={valores.ultimoNumeroPedido}
            />
            {/* O que a ficha mostrava ao abrir: o contador só se mexe se mudou. */}
            <input
              type="hidden"
              name="ultimoNumeroPedidoVisto"
              value={valores.ultimoNumeroPedido}
            />
          </div>
        </SecaoCartao>
      </fieldset>

      {editavel && (
        <div className="space-y-3">
          {/* Cada erro de campo aparece embaixo do campo; aqui só o que não é
              de campo nenhum, perto de onde a pessoa acabou de clicar. */}
          <ErroGeral />
          <div className="flex justify-end">
            <Botao type="submit" carregando={enviando}>
              {enviando ? "Salvando…" : rotuloEnvio}
            </Botao>
          </div>
        </div>
      )}
    </Formulario>
  );
}
