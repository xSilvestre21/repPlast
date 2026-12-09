"use client";

/**
 * O escritório como emitente da nota fiscal de serviço da comissão: os dados
 * que vão na nota, e o certificado digital. Só o administrador, fora do plano
 * Fornecedor e com o Nuvem Fiscal ligado no servidor (a página decide; as
 * ações conferem de novo).
 */

import { FileKey, ReceiptText } from "lucide-react";
import { useActionState } from "react";

import { CampoDocumento, CampoTelefone } from "@/components/campo-mascarado";
import { EnderecoPeloCep, type ValoresEndereco } from "@/components/endereco-pelo-cep";
import { ErroGeral, Formulario } from "@/components/formulario";
import { Botao, Campo, CampoSenha, Mensagem, RodapeCampo, SecaoCartao, Selecao } from "@/components/ui";
import { erroDoCampo } from "@/lib/erro-formulario";
import { CODIGO_SERVICO_PADRAO, REGIMES, type RegimeFiscal } from "@/lib/nota-fiscal";

import type { EstadoNotaFiscal } from "../notas-fiscais/acoes";

type Acao = (estado: EstadoNotaFiscal, formData: FormData) => Promise<EstadoNotaFiscal>;

export type ValoresNotaFiscal = ValoresEndereco & {
  cnpj: string;
  razaoSocial: string;
  inscricaoMunicipal: string;
  email: string;
  telefone: string;
  regime: RegimeFiscal | "";
  codigoServico: string;
  aliquotaIss: string;
  serie: string;
};

export function SecaoNotaFiscal({
  avisoDeTeste,
  configurada,
  valores,
  certificadoValidoAte,
  salvar,
  enviarCertificado,
}: {
  /** A faixa de homologação ou do modo simulado; `null` na produção. */
  avisoDeTeste: string | null;
  configurada: boolean;
  valores: ValoresNotaFiscal;
  /** "12/08/2027", ou `null` sem certificado. */
  certificadoValidoAte: string | null;
  salvar: Acao;
  enviarCertificado: Acao;
}) {
  const [estado, enviar, salvando] = useActionState(salvar, {});
  const [estadoCert, enviarCert, enviandoCert] = useActionState(enviarCertificado, {});

  return (
    <>
      <SecaoCartao
        icone={ReceiptText}
        titulo="Nota fiscal da comissão"
        descricao="Os dados do escritório na nota de serviço que vai para cada indústria. A nota é emitida em Comissões, no cartão da indústria do mês."
      >
        {avisoDeTeste && <Mensagem tom="perigo">{avisoDeTeste}</Mensagem>}
        <Formulario estado={estado} action={enviar} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <CampoDocumento name="cnpj" rotulo="CNPJ do escritório" required defaultValue={valores.cnpj} />
            <Campo name="razaoSocial" rotulo="Razão social" required defaultValue={valores.razaoSocial} />
            <Campo
              name="inscricaoMunicipal"
              rotulo="Inscrição municipal"
              defaultValue={valores.inscricaoMunicipal}
              dica="Está no alvará ou no cadastro da prefeitura."
            />
            <Campo name="email" rotulo="E-mail do escritório" type="email" required defaultValue={valores.email} />
            <CampoTelefone name="telefone" rotulo="Telefone" defaultValue={valores.telefone} />
          </div>

          <EnderecoPeloCep valores={valores} />

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 items-start">
            <Selecao name="regime" rotulo="Regime tributário" required defaultValue={valores.regime} className="lg:col-span-2">
              <option value="" disabled>
                Escolha…
              </option>
              {Object.entries(REGIMES).map(([codigo, nome]) => (
                <option key={codigo} value={codigo}>
                  {nome}
                </option>
              ))}
            </Selecao>
            <Campo
              name="codigoServico"
              rotulo="Código do serviço"
              numero="inteiro"
              maxLength={6}
              defaultValue={valores.codigoServico || CODIGO_SERVICO_PADRAO}
              dica="100901: representação comercial. Confirme com o contador."
            />
            <Campo
              name="aliquotaIss"
              rotulo="Alíquota do ISS (%)"
              numero="decimal"
              defaultValue={valores.aliquotaIss}
              dica="Só se a prefeitura não informar sozinha."
            />
            <Campo name="serie" rotulo="Série" numero="inteiro" maxLength={5} defaultValue={valores.serie || "1"} />
            <Campo
              name="proximoNumero"
              rotulo="Número da próxima nota"
              numero="inteiro"
              dica={
                configurada
                  ? "Vazio mantém a numeração atual."
                  : "Já emite notas por outro sistema? Ponha o número seguinte ao último."
              }
            />
          </div>

          <ErroGeral />
          <Mensagem tom="verde">{estado.ok}</Mensagem>

          <div className="flex justify-end">
            <Botao type="submit" variante="secundaria" carregando={salvando}>
              {salvando ? "Salvando…" : "Salvar dados da nota"}
            </Botao>
          </div>
        </Formulario>
      </SecaoCartao>

      {/* Sempre à vista: escondido até salvar os dados, ninguém sabia onde ele ficava. */}
      <SecaoCartao
        icone={FileKey}
        titulo="Certificado digital"
        descricao={
          certificadoValidoAte
            ? `Certificado A1 recebido, válido até ${certificadoValidoAte}. Mande o novo quando renovar.`
            : "O certificado A1 (.pfx) do escritório assina as notas. Ele vai direto para o serviço de notas e não fica guardado no RepPlast."
        }
      >
        {!configurada ? (
          <p className="text-corpo text-tinta-2">
            Primeiro preencha os dados da nota, logo acima, e clique em “Salvar dados da nota”. O envio do
            certificado aparece aqui em seguida.
          </p>
        ) : (
          <Formulario estado={estadoCert} action={enviarCert} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2 items-start">
              <div>
                <input
                  type="file"
                  name="certificado"
                  accept=".pfx,.p12,application/x-pkcs12"
                  aria-invalid={erroDoCampo(estadoCert, "certificado") ? true : undefined}
                  aria-describedby="certificado-rodape"
                  className="block w-full text-corpo text-tinta-2
                    file:mr-3 file:rounded-full file:border-0 file:px-4 file:py-2 file:text-corpo
                    file:font-medium file:cursor-pointer file:bg-tinta file:text-papel
                    hover:file:brightness-110 file:transition-all"
                />
                <RodapeCampo
                  id="certificado-rodape"
                  erro={erroDoCampo(estadoCert, "certificado")}
                  dica="O arquivo .pfx ou .p12 que a certificadora mandou."
                />
              </div>
              <CampoSenha name="senhaCertificado" rotulo="Senha do certificado" autoComplete="off" />
            </div>

            <ErroGeral />
            <Mensagem tom="verde">{estadoCert.ok}</Mensagem>

            <div className="flex justify-end">
              <Botao type="submit" variante="secundaria" carregando={enviandoCert}>
                {enviandoCert ? "Enviando…" : certificadoValidoAte ? "Trocar certificado" : "Enviar certificado"}
              </Botao>
            </div>
          </Formulario>
        )}
      </SecaoCartao>
    </>
  );
}
