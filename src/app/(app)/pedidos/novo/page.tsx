import { BotaoLink, Cabecalho, EstadoVazio } from "@/components/ui";
import { ehPlanoFornecedor } from "@/lib/planos";
import { escopoAtual } from "@/lib/sessao";
import { soIndustriasMarcadas } from "@/lib/industrias-do-ator";

import { criarPedido } from "../acoes";
import { FormularioNovoPedido } from "./formulario";
import { FilePlus2, UserRoundPlus } from "lucide-react";
import { Pagina } from "@/components/pagina";

export default async function PaginaNovoPedido() {
  const { organizacaoId, usuarioId, ehAdmin, podeCadastrar, plano, db } = await escopoAtual();
  const industriaUnica = ehPlanoFornecedor(plano);

  const [clientes, fornecedores] = await Promise.all([
    db.cliente.findMany({
      where: { organizacaoId, ativo: true },
      orderBy: { apelido: "asc" },
      select: { id: true, apelido: true, municipio: true, uf: true },
    }),
    db.fornecedor.findMany({
      where: { organizacaoId, ativo: true, ...soIndustriasMarcadas({ ehAdmin, usuarioId }) },
      orderBy: { nome: "asc" },
      select: { id: true, nome: true, ipiPercentual: true },
    }),
  ]);

  if (clientes.length === 0 || fornecedores.length === 0) {
    return (
      <Pagina>
        <Cabecalho
          voltar={{ href: "/pedidos", rotulo: "Pedidos" }}
          icone={FilePlus2}
          titulo="Novo pedido"
          acao={
            (clientes.length === 0 ? podeCadastrar : ehAdmin && !industriaUnica) && (
              <BotaoLink
                href={clientes.length === 0 ? "/clientes/novo" : "/fornecedores/novo"}
                icone={UserRoundPlus}
              >
                {clientes.length === 0 ? "Cadastrar cliente" : "Cadastrar indústria"}
              </BotaoLink>
            )
          }
        />
        <EstadoVazio>
          {ehAdmin || (podeCadastrar && clientes.length === 0)
            ? `Falta cadastrar ${clientes.length === 0 ? "um cliente" : "uma indústria"} antes de lançar pedido.`
            : `${clientes.length === 0 ? "Nenhum cliente atendido" : "Nenhuma indústria marcada"} para você ainda. Quem cadastra e marca é o escritório — peça ao administrador.`}
        </EstadoVazio>
      </Pagina>
    );
  }

  return (
    <Pagina>
      <Cabecalho
        voltar={{ href: "/pedidos", rotulo: "Pedidos" }}
        icone={FilePlus2}
        titulo="Novo pedido"
        descricao={
          industriaUnica
            ? "O número é o seguinte da sequência da empresa, a mesma de todos os vendedores."
            : "O número é gerado na sequência desta indústria."
        }
      />
      <FormularioNovoPedido
        acao={criarPedido}
        comAmostra
        industriaUnica={industriaUnica}
        clientes={clientes.map((c) => ({
          id: c.id,
          rotulo: c.apelido,
          detalhe: c.municipio ? `${c.municipio}/${c.uf ?? ""}` : undefined,
        }))}
        fornecedores={fornecedores.map((f) => ({
          id: f.id,
          rotulo: f.nome,
          detalhe: `IPI ${Number(f.ipiPercentual).toLocaleString("pt-BR")}%`,
        }))}
      />
    </Pagina>
  );
}
