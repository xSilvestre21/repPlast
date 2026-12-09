import { notFound } from "next/navigation";

import { AcaoComRecusa } from "@/components/acao-com-recusa";
import { Botao, BotaoLink, Cabecalho, Selo } from "@/components/ui";
import { ehPlanoFornecedor } from "@/lib/planos";
import { escopoAtual } from "@/lib/sessao";

import { alternarAtivoProduto, atualizarProduto, excluirProduto } from "../acoes";
import { carregarClientes, carregarFornecedores, paraCampo } from "../dados";
import { FormularioProduto } from "../formulario";
import { BotaoExcluir } from "@/components/botao-excluir";
import { recusaExcluirProduto } from "@/lib/recusa-exclusao";
import { Archive, ArchiveRestore, Package, Pencil } from "lucide-react";
import { Pagina } from "@/components/pagina";

export default async function PaginaProduto({
  params,
  searchParams,
}: PageProps<"/produtos/[id]">) {
  const { id } = await params;

  const { organizacaoId, usuarioId, ehAdmin, podeCadastrar, plano, db } = await escopoAtual();

  const [produto, fornecedores, clientes, propostas, itensDePedido] = await Promise.all([
    db.produto.findFirst({
      where: { id, organizacaoId },
      include: { aditivos: { select: { aditivoId: true } } },
    }),
    carregarFornecedores(id),
    carregarClientes(id),
    // As propostas em que ele está, para a pergunta de excluir dizer o que muda nelas.
    db.orcamento.count({ where: { organizacaoId, itens: { some: { produtoId: id } } } }),
    db.pedidoItem.count({ where: { produtoId: id } }),
  ]);

  if (!produto) notFound();

  const parametros = await searchParams;
  /*
   * A ficha abre para LEITURA, como pedido e proposta gravados: uma tela que
   * já chega editável convida a mexer sem querer num cadastro que sai impresso
   * nos pedidos. Editável só quando se clicou em Editar (`?editar=1`) — e
   * só para o administrador: o preposto consulta o cadastro, não mexe nele.
   *
   * No plano Fornecedor o vendedor mexe só no produto que ele cadastrou — a
   * mesma regra que o banco aplica.
   */
  const podeAlterar = ehAdmin || (podeCadastrar && produto.criadoPorId === usuarioId);
  const editavel = podeAlterar && parametros.editar === "1";

  const avisoExclusao =
    "Ele some do catálogo e não pode mais ser lançado em pedidos e propostas." +
    (propostas > 0
      ? ` ${propostas === 1 ? "Na proposta em que ele está" : `Nas ${propostas} propostas em que ele está`}, ` +
        "a linha continua com o mesmo preço, mas volta a ser só a conta: para virar pedido, " +
        "cadastre o produto de novo."
      : "");

  return (
    <Pagina>
      <Cabecalho
        voltar={{ href: "/produtos", rotulo: "Produtos" }}
        icone={Package}
        titulo="Produto"
        descricao={produto.descricao}
        selo={!produto.ativo ? <Selo tom="cancelado">Inativo</Selo> : undefined}
        acao={
          podeAlterar && (
          <div className="flex flex-wrap items-start gap-2">
            {!editavel && (
              <BotaoLink href={`/produtos/${produto.id}?editar=1`} icone={Pencil}>
                Editar
              </BotaoLink>
            )}
            {/* Inativar é o caminho do produto que o cliente deixou de comprar:
                some das escolhas sem apagar nada. Excluir fica para o cadastro
                feito por engano. */}
            <AcaoComRecusa acao={alternarAtivoProduto.bind(null, produto.id)} alinhamento="inicio">
              <Botao
                type="submit"
                variante="secundaria"
                icone={produto.ativo ? Archive : ArchiveRestore}
              >
                {produto.ativo ? "Marcar como inativo" : "Reativar"}
              </Botao>
            </AcaoComRecusa>
            <BotaoExcluir
              rotulo="Excluir produto"
              nome={produto.descricao}
              aviso={avisoExclusao}
              impedimento={recusaExcluirProduto(itensDePedido)}
              acao={excluirProduto.bind(null, produto.id)}
            />
          </div>
          )
        }
      />

      {!produto.ativo && (
        // Neutro, e não vermelho: inativo é situação, não erro.
        <p className="mb-5 rounded-suave border border-filete bg-folha-2 px-4 py-3 text-corpo text-tinta-2">
          Produto inativo: não aparece ao adicionar item em pedido ou proposta, nem na ficha do
          cliente e na lista padrão de produtos. Pedidos e propostas em que ele já entrou
          continuam como estão.
        </p>
      )}

      <FormularioProduto
        industriaUnica={ehPlanoFornecedor(plano)}
        fornecedores={fornecedores}
        clientes={clientes}
        acao={atualizarProduto.bind(null, produto.id)}
        rotuloEnvio="Salvar e voltar"
        editavel={editavel}
        valores={{
          fornecedorId: produto.fornecedorId,
          clienteId: produto.clienteId ?? "",
          familia: produto.familia,
          codigoFornecedor: produto.codigoFornecedor ?? "",
          codigoCliente: produto.codigoCliente ?? "",
          descricao: produto.descricao,
          material: produto.material ?? "",
          complemento: produto.complemento ?? "",
          unidadeRotulo: produto.unidadeRotulo ?? "",
          larguraCm: paraCampo(produto.larguraCm),
          comprimentoCm: paraCampo(produto.comprimentoCm),
          espessuraMm: paraCampo(produto.espessuraMm),
          densidade: paraCampo(produto.densidade),
          sanfona: produto.sanfona ?? "",
          fatorKg: paraCampo(produto.fatorKg, 2),
          larguraMm: paraCampo(produto.larguraMm),
          metragemM: paraCampo(produto.metragemM),
          micragem: paraCampo(produto.micragem),
          unidadesPorCaixa: produto.unidadesPorCaixa?.toString() ?? "",
          precoUnidade: paraCampo(produto.precoUnidade, 2),
          precoCaixa: paraCampo(produto.precoCaixa, 2),
          precoKg: paraCampo(produto.precoKg, 2),
          unidadeAvulsa: produto.unidadeAvulsa ?? "UN",
          precoAvulso: paraCampo(produto.precoAvulso, 2),
          capacidade: paraCampo(produto.capacidade),
          capacidadeUnidade: produto.capacidadeUnidade ?? "",
          alturaCm: paraCampo(produto.alturaCm),
          diametroMm: paraCampo(produto.diametroMm),
          larguraM: paraCampo(produto.larguraM),
          comprimentoMm: paraCampo(produto.comprimentoMm),
          materialTampa: produto.materialTampa ?? "",
          complementoTampa: produto.complementoTampa ?? "",
          fornecedorTampaId: produto.fornecedorTampaId ?? "",
          fornecedorTampaVariavel: produto.fornecedorTampaVariavel ? "1" : "",
          codigoTampa: produto.codigoTampa ?? "",
          acabamento: produto.acabamento ?? "",
          acabamentoValorCom: paraCampo(produto.acabamentoValorCom, 2),
          acabamentoValorSem: paraCampo(produto.acabamentoValorSem, 2),
          aditivos: produto.aditivos.map((a) => a.aditivoId),
        }}
      />
    </Pagina>
  );
}
