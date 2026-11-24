import { LockKeyhole } from "lucide-react";

import { BotaoLink, EstadoVazio } from "@/components/ui";

/**
 * Uma tela que só o administrador do escritório usa, aberta por um preposto.
 *
 * Eram dois caminhos, e nenhum dizia o motivo: as telas de prepostos
 * respondiam "Não encontramos esta página — o cadastro pode ter sido
 * excluído", e "Novo cliente", "Nova indústria" e "Novo produto" voltavam
 * para a lista sem uma palavra. Quem chegava por um link guardado achava que
 * o sistema tinha perdido alguma coisa.
 *
 * Diz o que a tela faz, quem faz, e dá o caminho para o que o preposto usa.
 */
export function SoAdministrador({
  oQue,
  voltar,
}: {
  /** O que a tela faz, como frase: "Cadastrar cliente novo é com o administrador do escritório." */
  oQue: string;
  voltar: { href: string; rotulo: string };
}) {
  return (
    <div className="py-10">
      <EstadoVazio
        icone={LockKeyhole}
        titulo="Esta tela é só do administrador"
        acao={
          <BotaoLink href={voltar.href} variante="secundaria">
            {voltar.rotulo}
          </BotaoLink>
        }
      >
        {oQue} Se precisar, peça a essa pessoa.
      </EstadoVazio>
    </div>
  );
}
