import Link from "next/link";
import { Factory, Plus, Sparkles, Users } from "lucide-react";

import { nomeDoMes } from "@/components/navegador-mes";
import { BotaoLink, Cabecalho, Cartao, EstadoVazio, Placa, Selo, formatarMoeda } from "@/components/ui";
import { Pagina } from "@/components/pagina";
import { SoAdministrador } from "@/components/so-administrador";
import { competenciaDe } from "@/lib/comissao";
import { escreverNumeroBr } from "@/lib/numero-br";
import { ehPlanoFornecedor, nomesDaEquipe, PLANOS, temEquipe } from "@/lib/planos";
import { quantos } from "@/lib/quantos";
import { escopoAtual } from "@/lib/sessao";

import { AvatarPreposto } from "./avatar-preposto";
import { prepostosComComissao } from "./consulta";

/**
 * A equipe em cards: um por preposto, com o que se quer saber de relance —
 * o acordo, a carteira e quanto ele já fez no mês. O card inteiro abre a ficha
 * (`/prepostos/[id]`), onde estão o resto e a edição. Inscrever é uma página
 * própria (`/prepostos/novo`), como o cadastro de cliente e de indústria.
 */
export default async function PaginaPrepostos() {
  const { organizacaoId, db, ehAdmin, plano } = await escopoAtual();
  const nomes = nomesDaEquipe(plano);
  const planoFornecedor = ehPlanoFornecedor(plano);

  // Preposto não administra preposto. Some da navegação dele, e aqui diz por quê.
  if (!ehAdmin) {
    return (
      <SoAdministrador
        oQue={`Cuidar da equipe de ${nomes.varios} — acesso, comissão e clientes de cada um — é com o administrador do ${nomes.casa}. A sua comissão está em Comissões.`}
        voltar={{ href: "/comissoes", rotulo: "Ver a sua comissão" }}
      />
    );
  }

  if (!temEquipe(plano)) return <ConvitePlus />;

  const competencia = competenciaDe(new Date());
  const todos = await prepostosComComissao(db, organizacaoId, competencia);
  // Quem tem acesso primeiro, cada grupo em ordem alfabética.
  const prepostos = [...todos].sort(
    (a, b) => Number(b.ativo) - Number(a.ativo) || a.nomeCompleto.localeCompare(b.nomeCompleto, "pt-BR"),
  );
  const ativos = prepostos.filter((p) => p.ativo).length;
  // Só o mês ("outubro"): com o ano, o rótulo não cabia na coluna do card.
  const mes = nomeDoMes(competencia).split(" ")[0].toLowerCase();

  return (
    <Pagina>
      <Cabecalho
        icone={Users}
        titulo={nomes.Varios}
        selo={
          // Como nas outras listas; sem busca, o "de" é dos que estão sem acesso.
          prepostos.length > 0 && (
            <span className="chip numerico">
              {ativos === prepostos.length
                ? quantos(prepostos.length, nomes.um, nomes.varios)
                : `${ativos} ${ativos === 1 ? "ativo" : "ativos"} de ${quantos(prepostos.length, nomes.um, nomes.varios)}`}
            </span>
          )
        }
        descricao={
          planoFornecedor
            ? "Quem vende pela empresa. Cada um entra com o próprio login, cadastra os próprios clientes e produtos e enxerga apenas a carteira dele — inclusive a comissão."
            : "Quem vende por você. Cada um entra com o próprio login e enxerga apenas a carteira dele — inclusive a comissão."
        }
        acao={
          <BotaoLink href="/prepostos/novo" icone={Plus}>
            {`Novo ${nomes.um}`}
          </BotaoLink>
        }
      />

      <div className="space-y-5">
        {prepostos.length === 0 ? (
          <EstadoVazio icone={Users}>
            {`Nenhum ${nomes.um} inscrito ainda.`}
            <br />
            Quem você inscrever aqui entra com o próprio login e enxerga só a carteira dele.
          </EstadoVazio>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {prepostos.map((p) => (
              <Link key={p.id} href={`/prepostos/${p.id}`} className="block group">
                <Cartao className={`h-full elevavel p-5 flex flex-col gap-5 ${p.ativo ? "" : "opacity-70"}`}>
                  <div className="flex items-center gap-3.5 min-w-0">
                    <AvatarPreposto nome={p.nomeCompleto} cor={p.cor} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-realce font-semibold truncate group-hover:text-carimbo transition-colors">
                          {p.nomeCompleto}
                        </span>
                        {!p.ativo && <Selo>sem acesso</Selo>}
                      </div>
                      <div className="text-mini text-tinta-3 truncate">{p.email}</div>
                    </div>
                  </div>

                  <dl className="grid grid-cols-3 gap-3">
                    <Numero
                      valor={
                        p.comissaoPercentualPadrao
                          ? `${escreverNumeroBr(p.comissaoPercentualPadrao.toString())}%`
                          : "—"
                      }
                      rotulo={planoFornecedor ? "da venda" : "da comissão"}
                    />
                    <Numero
                      valor={p._count.clientes}
                      rotulo={p._count.clientes === 1 ? "cliente" : "clientes"}
                    />
                    <Numero valor={formatarMoeda(p.comissao.prevista)} rotulo={`em ${mes}`} />
                  </dl>

                  {/* No plano Fornecedor a indústria é uma só, e todos a têm. */}
                  {!planoFornecedor && (
                  <div className="mt-auto pt-4 border-t border-filete flex items-center gap-2 text-mini text-tinta-3 min-w-0">
                    <Factory size={13} strokeWidth={2} aria-hidden="true" className="shrink-0" />
                    <span className="truncate">
                      {p.fornecedores.length === 0
                        ? "Nenhuma indústria marcada"
                        : p.fornecedores
                            .map((f) => f.fornecedor.nome)
                            .sort()
                            .join(", ")}
                    </span>
                  </div>
                  )}
                </Cartao>
              </Link>
            ))}
          </div>
        )}
      </div>
    </Pagina>
  );
}

function Numero({ valor, rotulo }: { valor: React.ReactNode; rotulo: string }) {
  return (
    <div className="min-w-0">
      <dt className="sr-only">{rotulo}</dt>
      <dd className="numerico text-corpo font-semibold text-tinta truncate">{valor}</dd>
      <dd className="text-mini text-tinta-3 truncate">{rotulo}</dd>
    </div>
  );
}

/**
 * O que a pessoa vê quando o escritório está no Solo.
 *
 * Um 404 seria mentira: a seção existe, ela só não está contratada. O botão
 * leva à troca de plano, em Configurações › Escritório — antes não havia onde
 * trocar, e a tela pedia para falar com o suporte.
 */
function ConvitePlus() {
  return (
    <Pagina>
      <Cabecalho
        icone={Users}
        titulo="Prepostos"
        descricao="Põe gente para vender por você, com login próprio."
      />

      <Cartao marcada className="p-6 sm:p-8">
        <div className="flex flex-col gap-4 max-w-xl">
          <Placa icone={Sparkles} tom="sol" />
          <h2 className="text-realce font-semibold tracking-[-0.01em]">
            Isto faz parte do plano {PLANOS.PLUS.nome}
          </h2>
          <p className="text-corpo text-tinta-2 leading-relaxed">
            No {PLANOS.PLUS.nome}, você inscreve prepostos e dá acesso a eles. Cada um entra com o próprio
            e-mail e enxerga apenas os clientes, pedidos e comissões que são dele — o que você
            vê continua sendo tudo.
          </p>
          <p className="text-corpo text-tinta-2 leading-relaxed">
            A comissão passa a ser rateada: a indústria paga ao escritório, e cada preposto
            recebe a fatia combinada com ele.
          </p>
          <p className="text-corpo text-tinta-3 leading-relaxed">
            Seu escritório está no plano {PLANOS.PADRAO.nome}. O {PLANOS.PLUS.nome} custa{" "}
            {formatarMoeda(PLANOS.PLUS.precoMensal.toString())} por mês, com{" "}
            {PLANOS.PLUS.prepostosInclusos} prepostos inclusos.
          </p>
          <div>
            <BotaoLink href="/configuracoes#escritorio" icone={Sparkles}>
              Ver planos e trocar
            </BotaoLink>
          </div>
        </div>
      </Cartao>
    </Pagina>
  );
}
