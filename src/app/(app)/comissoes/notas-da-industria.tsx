"use client";

/**
 * A nota fiscal de serviço da comissão, no cartão de cada indústria do mês: o
 * "Emitir nota" e as notas já emitidas, com PDF, XML, "Atualizar" e
 * "Cancelar". Só o administrador, e fora do plano Fornecedor — a página decide;
 * as ações (`notas-fiscais/acoes.ts`) conferem de novo.
 *
 * O comum é uma nota por indústria por mês, com a soma do que ela pagou. O
 * valor já vem com o recebido do mês menos o que já saiu em nota.
 */

import { FileCode, FileText, Info, ReceiptText, RefreshCw, XCircle } from "lucide-react";
import { useActionState, useState } from "react";

import { AcaoComRecusa } from "@/components/acao-com-recusa";
import { useAoSalvar } from "@/components/ao-salvar";
import { CampoMoeda } from "@/components/campo-mascarado";
import { Dialogo } from "@/components/dialogo";
import { type ContaEnvio, type ContatoEnvio, EnvioPorEmail } from "@/components/envio-email";
import { ErroGeral, Formulario } from "@/components/formulario";
import { AreaTexto, Botao, BotaoLink, Mensagem, Selecao, Selo, type TomSelo } from "@/components/ui";
import type { EstadoEnvio } from "@/lib/envio-pedido";
import {
  JUSTIFICATIVA_MAXIMA,
  MOTIVOS_DE_CANCELAMENTO,
  type StatusNotaFiscal,
} from "@/lib/nota-fiscal";

import type { EstadoNotaFiscal } from "../notas-fiscais/acoes";

type Acao = (estado: EstadoNotaFiscal, formData: FormData) => Promise<EstadoNotaFiscal>;

export type NotaDaIndustria = {
  id: string;
  numero: string | null;
  /** Já formatado: "R$ 1.234,56". */
  valor: string;
  status: StatusNotaFiscal;
  motivo: string | null;
  /** "09/12/2026" — da autorização, ou do envio. */
  data: string;
  atualizar: Acao;
  cancelar: Acao;
  enviar: (estado: EstadoEnvio, formData: FormData) => Promise<EstadoEnvio>;
};

/** Para quem a nota vai por e-mail: as caixas de quem envia e os contatos da indústria. */
type Envio = { contas: ContaEnvio[]; contatos: ContatoEnvio[]; industria: string; nomeDoMes: string };

const SELO: Record<StatusNotaFiscal, { tom: TomSelo; rotulo: string }> = {
  PROCESSANDO: { tom: "carimbo", rotulo: "Processando" },
  AUTORIZADA: { tom: "verde", rotulo: "Autorizada" },
  RECUSADA: { tom: "perigo", rotulo: "Recusada" },
  CANCELADA: { tom: "cancelado", rotulo: "Cancelada" },
};

export function NotasDaIndustria({
  industria,
  nomeDoMes,
  bloqueio,
  avisoDeTeste,
  sugestao,
  notas,
  emitir,
  contas,
  contatos,
}: {
  industria: string;
  /** "novembro de 2026". */
  nomeDoMes: string;
  /** Por que ainda não dá para emitir ("preencha Configurações → Nota fiscal"), ou `null`. */
  bloqueio: string | null;
  /** A faixa de homologação ou do modo simulado; `null` na produção. */
  avisoDeTeste: string | null;
  /** O valor ("1.234,56") e a descrição que o formulário já traz. */
  sugestao: { valor: string; descricao: string };
  notas: NotaDaIndustria[];
  emitir: Acao;
  contas: ContaEnvio[];
  contatos: ContatoEnvio[];
}) {
  const [aberto, setAberto] = useState(false);

  return (
    <div className="mb-4 rounded-suave border border-filete bg-folha-2 px-4 py-3 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-corpo text-tinta-2 flex items-center gap-2">
          <ReceiptText size={16} aria-hidden="true" className="shrink-0" />
          {notas.length === 0
            ? `Nenhuma nota fiscal da comissão de ${nomeDoMes} para a ${industria}.`
            : `Notas fiscais da comissão de ${nomeDoMes}`}
        </p>
        {bloqueio ? (
          <p className="text-mini text-tinta-3 max-w-md flex items-start gap-1.5">
            <Info size={14} aria-hidden="true" className="shrink-0 mt-0.5" />
            {bloqueio}
          </p>
        ) : (
          <Botao type="button" variante="secundaria" tamanho="compacto" icone={ReceiptText} onClick={() => setAberto(true)}>
            Emitir nota
          </Botao>
        )}
      </div>

      {notas.length > 0 && (
        <ul className="divide-y divide-filete">
          {notas.map((nota) => (
            <LinhaDaNota key={nota.id} nota={nota} envio={{ contas, contatos, industria, nomeDoMes }} />
          ))}
        </ul>
      )}

      <Dialogo
        aberto={aberto}
        aoFechar={() => setAberto(false)}
        titulo={`Nota fiscal para a ${industria}`}
        descricao={`Comissão de ${nomeDoMes}. A ${industria} é a tomadora do serviço: a nota sai com o CNPJ e o endereço da ficha dela.`}
        fecharNoFundo={false}
      >
        <FormularioDaNota
          emitir={emitir}
          sugestao={sugestao}
          avisoDeTeste={avisoDeTeste}
          aoEmitir={() => setAberto(false)}
        />
      </Dialogo>
    </div>
  );
}

function FormularioDaNota({
  emitir,
  sugestao,
  avisoDeTeste,
  aoEmitir,
}: {
  emitir: Acao;
  sugestao: { valor: string; descricao: string };
  avisoDeTeste: string | null;
  aoEmitir: () => void;
}) {
  const [estado, enviar, emitindo] = useActionState(emitir, {});
  useAoSalvar(estado, aoEmitir);

  return (
    <Formulario estado={estado} action={enviar} className="space-y-4">
      {avisoDeTeste && <Mensagem tom="perigo">{avisoDeTeste}</Mensagem>}
      <CampoMoeda
        name="valor"
        rotulo="Valor da nota"
        defaultValue={sugestao.valor}
        data-autofocus
        dica="Já vem com o recebido do mês, menos o que já saiu em nota. Pode mudar."
      />
      <AreaTexto
        name="descricao"
        rotulo="Descrição do serviço"
        rows={4}
        defaultValue={sugestao.descricao}
        dica="Sai na nota como está aqui."
      />

      <ErroGeral />

      <Botao type="submit" carregando={emitindo} className="max-sm:w-full max-sm:py-3">
        {emitindo ? "Emitindo — pode levar alguns segundos…" : "Emitir nota"}
      </Botao>
    </Formulario>
  );
}

function LinhaDaNota({ nota, envio }: { nota: NotaDaIndustria; envio: Envio }) {
  const [cancelando, setCancelando] = useState(false);
  const selo = SELO[nota.status];
  const temArquivo = nota.status === "AUTORIZADA" || nota.status === "CANCELADA";
  const aguardando = nota.status === "PROCESSANDO" || (nota.status === "AUTORIZADA" && nota.motivo !== null);

  return (
    <li className="py-2.5 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-corpo">
          <span className="font-semibold">{nota.numero ? `NFS-e nº ${nota.numero}` : "NFS-e"}</span>
          <span className="numerico">{nota.valor}</span>
          <span className="text-tinta-3 text-mini numerico">{nota.data}</span>
          <Selo tom={selo.tom}>{selo.rotulo}</Selo>
        </div>

        <div className="flex flex-wrap items-start gap-2">
          {temArquivo && (
            <>
              <BotaoLink
                href={`/notas-fiscais/${nota.id}/pdf`}
                prefetch={false}
                variante="secundaria"
                tamanho="compacto"
                icone={FileText}
              >
                PDF
              </BotaoLink>
              <BotaoLink
                href={`/notas-fiscais/${nota.id}/xml`}
                prefetch={false}
                variante="secundaria"
                tamanho="compacto"
                icone={FileCode}
              >
                XML
              </BotaoLink>
            </>
          )}
          {nota.status === "AUTORIZADA" && <EnviarNota nota={nota} envio={envio} />}
          {aguardando && (
            <AcaoComRecusa acao={nota.atualizar}>
              <Botao type="submit" variante="secundaria" tamanho="compacto" icone={RefreshCw}>
                Atualizar
              </Botao>
            </AcaoComRecusa>
          )}
          {nota.status === "AUTORIZADA" && (
            <Botao type="button" variante="perigo" tamanho="compacto" icone={XCircle} onClick={() => setCancelando(true)}>
              Cancelar
            </Botao>
          )}
        </div>
      </div>

      {nota.motivo && (
        <p
          className={`mt-1.5 text-mini whitespace-pre-line ${nota.status === "RECUSADA" ? "text-perigo" : "text-tinta-2"}`}
        >
          {nota.motivo}
        </p>
      )}

      <Dialogo
        aberto={cancelando}
        aoFechar={() => setCancelando(false)}
        titulo={`Cancelar a ${nota.numero ? `NFS-e nº ${nota.numero}` : "nota"}?`}
        descricao="O cancelamento vai para a prefeitura e não se desfaz. O prazo para cancelar é dela, e muda de cidade para cidade."
        fecharNoFundo={false}
      >
        <FormularioDeCancelamento cancelar={nota.cancelar} aoCancelar={() => setCancelando(false)} />
      </Dialogo>
    </li>
  );
}

function FormularioDeCancelamento({ cancelar, aoCancelar }: { cancelar: Acao; aoCancelar: () => void }) {
  const [estado, enviar, enviando] = useActionState(cancelar, {});
  useAoSalvar(estado, aoCancelar);

  return (
    <Formulario estado={estado} action={enviar} className="space-y-4">
      <Selecao name="codigo" rotulo="Motivo" defaultValue="1">
        {Object.entries(MOTIVOS_DE_CANCELAMENTO).map(([codigo, rotulo]) => (
          <option key={codigo} value={codigo}>
            {rotulo}
          </option>
        ))}
      </Selecao>
      <AreaTexto
        name="justificativa"
        rotulo="Justificativa"
        rows={3}
        maxLength={JUSTIFICATIVA_MAXIMA}
        data-autofocus
        placeholder="Ex.: Valor emitido errado, a indústria pagou menos."
        dica="A prefeitura pede de 15 a 255 caracteres."
      />

      <ErroGeral />

      <Botao type="submit" variante="perigo" carregando={enviando} className="max-sm:w-full max-sm:py-3">
        {enviando ? "Cancelando…" : "Cancelar a nota"}
      </Botao>
    </Formulario>
  );
}

function EnviarNota({ nota, envio }: { nota: NotaDaIndustria; envio: Envio }) {
  const qual = nota.numero ? `nº ${nota.numero}` : "";
  const nome = `nfse-${nota.numero?.replace(/[^\dA-Za-z-]/g, "") || nota.id.slice(0, 8)}`;

  return (
    <EnvioPorEmail
      compacto
      jaEnviado={false}
      acao={nota.enviar}
      contas={envio.contas}
      contatos={envio.contatos}
      nomeArquivoPdf={`${nome}.pdf`}
      textoPadrao={{
        assunto: `Nota fiscal de serviço ${qual} — comissão de ${envio.nomeDoMes}`.replace(/\s+/g, " "),
        corpo:
          `Olá,\n\nSegue a nota fiscal de serviço ${qual}, da comissão de ${envio.nomeDoMes}, no valor de ` +
          `${nota.valor}. O PDF e o XML vão anexos.\n`,
      }}
      documento={{
        titulo: `Enviar a nota ${qual} por e-mail`.replace(/\s+/g, " "),
        descricao: `Para a ${envio.industria}, com o PDF e o XML da nota anexos.`,
        rotuloPara: `Para — ${envio.industria}`,
        semContatos: <>Nenhum contato cadastrado nesta indústria. Digite o e-mail abaixo.</>,
        placeholderAvulsos: "Ex.: financeiro@industria.com.br",
        faltaDestinatario: "Escolha ou digite pelo menos um e-mail da indústria",
        tituloEntrega: `Nota enviada para a ${envio.industria}`,
        este: "esta nota",
      }}
    />
  );
}
