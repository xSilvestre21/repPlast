import { Plus, ScrollText } from "lucide-react";

import { ContagemDaLista, ContagemProvider } from "@/components/contagem-lista";
import { Pagina } from "@/components/pagina";
import { BotaoLink, Cabecalho } from "@/components/ui";
import { parametrosDaLista } from "@/lib/busca-lembrada-servidor";
import { ehPlanoFornecedor } from "@/lib/planos";
import { escopoAtual } from "@/lib/sessao";

import { filtroDePreposto } from "../clientes/carteira";
import { buscarPedidos, statusDoParametro } from "./consulta";
import { ListaPedidos } from "./lista";

export default async function PaginaPedidos({ searchParams }: PageProps<"/pedidos">) {
  const escopo = await escopoAtual();
  const { organizacaoId, ehAdmin, db } = escopo;
  // Sem filtro na URL, a busca que a pessoa deixou nesta seção (`busca-lembrada.ts`).
  const parametros = await parametrosDaLista("pedidos", await searchParams);

  /*
   * A URL decide como a tela ABRE — é o que faz o link copiado e o F5 trazerem
   * a mesma lista. Daí em diante quem pede as fatias é o cliente, sem navegar
   * (ver `lista.tsx`).
   */
  const busca = typeof parametros.busca === "string" ? parametros.busca.trim() : "";
  const status = statusDoParametro(parametros.status);
  const { prepostos, preposto } = await filtroDePreposto(escopo, parametros.preposto);

  /*
   * A primeira fatia vem daqui, renderizada no servidor. É isso que mantém a
   * cascata de entrada: as linhas já chegam no HTML, e a animação é da página
   * abrindo — não de uma lista que trocou de conteúdo.
   */
  const [inicial, total] = await Promise.all([
    buscarPedidos(db, organizacaoId, ehAdmin, { busca, status, preposto, pagina: 0 }),
    // O "de 128" do topo, cancelados inclusive — para o preposto, só os dele (RLS).
    db.pedido.count({ where: { organizacaoId } }),
  ]);

  return (
    <Pagina>
      <ContagemProvider total={total} inicial={inicial.quantos ?? 0}>
        <Cabecalho
          icone={ScrollText}
          titulo="Pedidos"
          selo={<ContagemDaLista singular="pedido" plural="pedidos" />}
          descricao={
            ehPlanoFornecedor(escopo.plano)
              ? "A numeração é uma só para a empresa inteira — cada pedido novo, de qualquer vendedor, pega o número seguinte."
              : "A numeração é própria de cada indústria — o nº 133 de uma não colide com o 133 de outra."
          }
          acao={
            <BotaoLink href="/pedidos/novo" icone={Plus}>
              Novo pedido
            </BotaoLink>
          }
        />

        <ListaPedidos
          inicial={inicial}
          buscaInicial={busca}
          statusInicial={status}
          prepostoInicial={preposto}
          prepostos={prepostos}
        />
      </ContagemProvider>
    </Pagina>
  );
}
