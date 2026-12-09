"use client";

import Link from "next/link";
import { useActionState } from "react";

import {
  CampoDocumentoCobranca,
  CampoTelefone,
} from "@/components/campo-mascarado";
import { CampoNomeEscritorio } from "@/components/campo-nome-escritorio";
import { RodapeCampo } from "@/components/campos";
import { useCampoDoFormulario } from "@/components/contexto-formulario";
import { EnderecoCobranca } from "@/components/entrada/endereco-cobranca";
import { ErroGeral, Formulario } from "@/components/formulario";
import { Botao, Campo, CampoSenha } from "@/components/ui";
import type { Plano } from "@/lib/planos";
import { TAMANHO_MINIMO_SENHA } from "@/lib/senha-regras";

import type { EstadoFormulario } from "./acoes";

type Acao = (
  estado: EstadoFormulario,
  formData: FormData,
) => Promise<EstadoFormulario>;

export function FormularioEntrada({
  acao,
  rotulo,
}: {
  acao: Acao;
  rotulo: string;
}) {
  const [estado, enviar, enviando] = useActionState(acao, {});

  return (
    <Formulario estado={estado} action={enviar} className="space-y-4">
      <Campo
        name="email"
        rotulo="E-mail"
        type="email"
        autoComplete="email"
        required
        autoFocus
      />
      <div>
        <CampoSenha
          name="senha"
          rotulo="Senha"
          autoComplete="current-password"
          required
        />
        <div className="mt-2 flex justify-end">
          <Link
            href="/esqueci-senha"
            className="relative alvo-toque text-mini text-tinta-2 underline underline-offset-4 decoration-tinta-3/40
              transition-colors hover:text-carimbo hover:decoration-carimbo"
          >
            Esqueceu sua senha?
          </Link>
        </div>
      </div>

      <ErroGeral />

      <Botao type="submit" carregando={enviando} className="w-full">
        {enviando ? "Entrando…" : rotulo}
      </Botao>
    </Formulario>
  );
}

/** "Esqueceu sua senha?": só o e-mail. */
export function FormularioEsqueciSenha({ acao }: { acao: Acao }) {
  const [estado, enviar, enviando] = useActionState(acao, {});

  return (
    <Formulario estado={estado} action={enviar} className="space-y-4">
      <Campo
        name="email"
        rotulo="E-mail"
        type="email"
        autoComplete="email"
        dica="O mesmo com que você entra no sistema."
        required
        autoFocus
      />

      <ErroGeral />

      <Botao type="submit" carregando={enviando} className="w-full">
        {enviando ? "Enviando…" : "Enviar link"}
      </Botao>
    </Formulario>
  );
}

/** A troca do e-mail de login, pelo link mandado ao endereço novo: só o botão. */
export function FormularioConfirmarEmail({ acao }: { acao: Acao }) {
  const [estado, enviar, enviando] = useActionState(acao, {});

  return (
    <Formulario estado={estado} action={enviar} className="space-y-4">
      <ErroGeral />

      <Botao type="submit" carregando={enviando} className="w-full">
        {enviando ? "Confirmando…" : "Confirmar e-mail novo"}
      </Botao>
    </Formulario>
  );
}

/** A senha nova, pelo link do e-mail. */
export function FormularioSenhaNova({ acao }: { acao: Acao }) {
  const [estado, enviar, enviando] = useActionState(acao, {});

  return (
    <Formulario estado={estado} action={enviar} className="space-y-4">
      <CampoSenha
        name="senha"
        rotulo="Senha nova"
        autoComplete="new-password"
        dica={`Pelo menos ${TAMANHO_MINIMO_SENHA} caracteres.`}
        required
        autoFocus
      />
      <CampoSenha
        name="confirmacao"
        rotulo="Repita a senha nova"
        autoComplete="new-password"
        required
      />

      <ErroGeral />

      <Botao type="submit" carregando={enviando} className="w-full">
        {enviando ? "Salvando…" : "Salvar senha nova"}
      </Botao>
    </Formulario>
  );
}

/** As datas e o valor do teste de quem começa agora (`datasDoTeste`). */
export interface DatasDoCadastro {
  hoje: string;
  ultimoDia: string;
  cobranca: string;
  valor: string;
}

export function FormularioCadastro({
  acao,
  plano,
  teste,
}: {
  acao: Acao;
  plano: Plano["slug"];
  teste: DatasDoCadastro;
}) {
  const [estado, enviar, enviando] = useActionState(acao, {});
  /*
   * O CPF/CNPJ que já usou o teste em outro escritório: o servidor recusa
   * apontando `pagarHoje`, e daí em diante o formulário pede o aceite de pagar
   * hoje no lugar do aceite do teste — inclusive depois de outra recusa, pelo
   * valor que volta marcado.
   */
  const pagarHoje = estado.campo === "pagarHoje" || estado.valores?.pagarHoje === "sim";

  return (
    <Formulario estado={estado} action={enviar} className="space-y-4">
      <input type="hidden" name="plano" value={plano} />

      {plano === "fornecedor" ? (
        <CampoNomeEscritorio
          rotulo="Nome da empresa"
          placeholder="Ex.: Plásticos Silva"
          dica={
            "É o nome da sua empresa no sistema: aparece no topo de todas as telas e é a indústria " +
            "dos pedidos dos seus vendedores. Prefira um nome curto — até uns 12 caracteres fica no " +
            "tamanho cheio; até 25 costuma caber. Dá para trocar depois em Configurações."
          }
          autoFocus
        />
      ) : (
        <CampoNomeEscritorio
          dica={
            "Vira a marca do RepPlast: aparece no topo de todas as telas, como um logo. Prefira um " +
            "nome curto — até uns 12 caracteres fica no tamanho cheio; até 25 costuma caber. Dá para " +
            "trocar depois em Configurações."
          }
          autoFocus
        />
      )}
      {/*
        Nome e sobrenome em caixas separadas, como em Configurações: numa caixa
        só, um nome composto ("Maria Clara") passava por nome completo, e o
        sobrenome nunca era pedido de verdade.
      */}
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo name="nome" rotulo="Nome" placeholder="Ex.: João" autoComplete="given-name" required />
        <Campo name="sobrenome" rotulo="Sobrenome" placeholder="Ex.: da Silva" autoComplete="family-name" required />
      </div>
      <Campo
        name="email"
        rotulo="E-mail"
        type="email"
        autoComplete="email"
        required
      />
      <CampoTelefone
        name="telefone"
        rotulo="Celular"
        placeholder="Ex.: (11) 91234-5678"
        dica="Com DDD. O pagamento da assinatura pede um telefone de contato."
        required
      />
      <CampoSenha
        name="senha"
        rotulo="Senha"
        autoComplete="new-password"
        minLength={TAMANHO_MINIMO_SENHA}
        dica={`Pelo menos ${TAMANHO_MINIMO_SENHA} caracteres.`}
        required
      />
      <CampoSenha
        name="confirmacao"
        rotulo="Repita a senha"
        autoComplete="new-password"
        required
      />

      {/*
        O que o pagamento pede. Fica por último e com a razão escrita:
        documento no meio de um cadastro de conta, sem explicação, é o campo
        que faz a pessoa desistir.
      */}
      <div className="pt-2">
        <p className="text-rotulo font-semibold text-tinta">
          Dados de cobrança
        </p>
        <p className="text-mini text-tinta-3 mt-0.5">
          O pagamento da assinatura pede o documento e o endereço de quem paga.
        </p>
      </div>
      <EnderecoCobranca
        documento={
          <CampoDocumentoCobranca
            name="documento"
            rotulo="CPF ou CNPJ"
            dica="O CNPJ novo, com letras, também vale."
            required
          />
        }
      />

      <ComoUsamosSeusDados />
      <AceiteDosTermos />
      {pagarHoje ? <AceiteDePagarHoje valor={teste.valor} /> : <AceiteDoTeste {...teste} />}

      <ErroGeral />

      <Botao type="submit" carregando={enviando} className="w-full">
        {pagarHoje
          ? enviando
            ? "Abrindo o pagamento…"
            : "Continuar para o pagamento"
          : enviando
            ? "Abrindo o cadastro do cartão…"
            : "Cadastrar o cartão e começar o teste"}
      </Botao>
    </Formulario>
  );
}

/**
 * O aviso forte dos 7 dias grátis, onde não dá para não ler: é uma caixa a
 * marcar, com a data e o valor da primeira cobrança. Repete o quadro "Como
 * funciona o teste" de propósito — quem rola direto até o botão passa por aqui.
 */
function AceiteDoTeste({ ultimoDia, cobranca, valor }: DatasDoCadastro) {
  const { erro, valorDigitado } = useCampoDoFormulario("teste");

  return (
    <div className="rounded-suave border border-verde/25 bg-verde-fraco px-4 py-3.5">
      <label className="flex items-start gap-2.5 text-corpo text-tinta leading-snug cursor-pointer">
        <input
          type="checkbox"
          name="teste"
          value="entendi"
          required
          defaultChecked={valorDigitado === "entendi"}
          aria-invalid={erro ? true : undefined}
          className="size-4 mt-0.5 shrink-0 accent-carimbo"
        />
        <span>
          <strong className="font-semibold">Entendi: nada é cobrado hoje.</strong> Se eu não cancelar
          até <span className="numerico font-semibold">{ultimoDia}</span>, a primeira mensalidade,
          de <span className="numerico font-semibold">{valor}</span>, é cobrada no cartão em{" "}
          <span className="numerico font-semibold">{cobranca}</span> — e depois todo mês.
        </span>
      </label>
      {/* O botão do checkout é do Asaas e diz "Pagar R$ 79,00" mesmo no teste. */}
      <p className="mt-2 pl-[1.625rem] text-rotulo text-tinta-2 leading-relaxed">
        No Asaas, o botão diz “Pagar {valor}”: é o valor da mensalidade, não uma cobrança agora. A
        data aparece lá mesmo, em “Primeira cobrança”: <span className="numerico">{cobranca}</span>.
      </p>
      <RodapeCampo erro={erro} />
    </div>
  );
}

/** O CPF/CNPJ que já testou: segue só quem marcar que sabe que paga hoje. */
function AceiteDePagarHoje({ valor }: { valor: string }) {
  const { erro, valorDigitado } = useCampoDoFormulario("pagarHoje");

  return (
    <div className="rounded-suave border border-filete-forte bg-folha-2 px-4 py-3.5">
      <label className="flex items-start gap-2.5 text-corpo text-tinta leading-snug cursor-pointer">
        <input
          type="checkbox"
          name="pagarHoje"
          value="sim"
          required
          defaultChecked={valorDigitado === "sim"}
          aria-invalid={erro ? true : undefined}
          className="size-4 mt-0.5 shrink-0 accent-carimbo"
        />
        <span>
          <strong className="font-semibold">Pagar a primeira mensalidade hoje.</strong> Este CPF/CNPJ
          já usou os 7 dias grátis: a mensalidade de{" "}
          <span className="numerico font-semibold">{valor}</span> é cobrada no cartão hoje, e depois
          todo mês.
        </span>
      </label>
      <RodapeCampo erro={erro} />
    </div>
  );
}

/**
 * O resumo do que é feito com os dados, ANTES do aceite (LGPD, art. 9º): quem
 * marca a caixa precisa ter visto o essencial sem abrir outra página. O texto
 * inteiro está em `/privacidade`.
 */
function ComoUsamosSeusDados() {
  return (
    <div className="rounded-suave bg-folha-2 px-4 py-3.5 text-mini text-tinta-2 leading-relaxed">
      <p className="text-rotulo font-semibold text-tinta">
        Como usamos os seus dados
      </p>
      <ul className="mt-1.5 list-disc pl-4 space-y-1 marker:text-tinta-3">
        <li>
          <strong className="font-semibold text-tinta">E-mail e senha:</strong>{" "}
          para você entrar e recuperar o acesso. A senha é guardada embaralhada
          — nem nós conseguimos lê-la.
        </li>
        <li>
          <strong className="font-semibold text-tinta">
            Celular, CPF/CNPJ e endereço:
          </strong>{" "}
          só para a cobrança, repassados ao Asaas. O cartão é digitado no Asaas
          e nunca passa pelo RepPlast. O CPF/CNPJ também confere se o documento
          já usou os 7 dias grátis.
        </li>
        <li>
          <strong className="font-semibold text-tinta">Aviso do teste:</strong>{" "}
          dois dias antes da primeira cobrança, mandamos um e-mail lembrando a
          data e o valor.
        </li>
        <li>
          <strong className="font-semibold text-tinta">Protegidos:</strong> os
          dados do seu escritório ficam isolados dos de qualquer outro, e nunca
          são vendidos nem usados para publicidade.
        </li>
      </ul>
    </div>
  );
}

/**
 * O aceite, desmarcado: consentimento só vale se for um ato da pessoa
 * (LGPD, art. 8º). Os textos abrem em outra aba, para quem lê não perder o
 * formulário preenchido.
 */
function AceiteDosTermos() {
  // Volta marcada depois de uma recusa em outro campo: o React limpa o form.
  const { erro, valorDigitado } = useCampoDoFormulario("termos");
  const classeLink =
    "text-carimbo font-medium underline underline-offset-4 decoration-carimbo/35 hover:decoration-carimbo";

  return (
    <div>
      <label className="flex items-start gap-2.5 text-corpo text-tinta-2 leading-snug cursor-pointer">
        <input
          type="checkbox"
          name="termos"
          value="aceito"
          required
          defaultChecked={valorDigitado === "aceito"}
          aria-invalid={erro ? true : undefined}
          className="size-4 mt-0.5 shrink-0 accent-carimbo"
        />
        <span>
          Li e aceito os{" "}
          <Link href="/termos" target="_blank" className={classeLink}>
            Termos de Uso
          </Link>{" "}
          e a{" "}
          <Link href="/privacidade" target="_blank" className={classeLink}>
            Política de Privacidade
          </Link>
          .
        </span>
      </label>
      <RodapeCampo erro={erro} />
    </div>
  );
}
