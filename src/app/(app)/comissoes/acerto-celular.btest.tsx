/**
 * Testes de navegador da apuração no celular em pé.
 *
 * O que se protege: abaixo de 640px a linha do pedido vira cartão — nada fica
 * escondido à direita, e cada valor tem o rótulo que perdeu com o cabeçalho —,
 * e "Lançar acerto" abre o painel numa folha que sobe de baixo, e não dentro
 * da linha, onde o formulário herdava a largura da tabela e saía cortado. Na
 * folha, as três respostas ficam uma embaixo da outra, inteiras.
 *
 * Rode com:  npm run test:navegador
 */

import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import { Tabela } from "@/components/ui";

import { type LinhaPedido, LinhaComissao } from "./acerto";
import { colunasDaComissao } from "./colunas";
import { EditorParcelas } from "./parcelas";

const PEDIDO: LinhaPedido = {
  id: "p1",
  numero: 2300,
  status: "ENVIADO",
  motivoCancelamento: "",
  apelidoCliente: "SUPERMERCADOS IRMÃOS CASTRO-MACHADO",
  prazoEntrega: "2026-10-05",
  entregueEm: null,
  base: "12500",
  percentual: "5",
  previsto: 625,
  valorRecebido: "",
  percentualRecebido: "",
  recebido: null,
  preposto: null,
  corPreposto: null,
  percentualPreposto: null,
  rateio: null,
  rateioRecebido: null,
  podeAcertar: true,
  pagaOCliente: false,
  parcela: null,
  venda: "12500",
  prazoPagamento: null,
  dataBaseParcelas: "2026-10-05",
  fechamento: "",
  dataCompetencia: "2026-10-05",
  parcelasAtuais: [],
  parcelasAcertadas: [],
  podeParcelar: true,
  parcelarExigeDesfazerAcerto: false,
  atraso: { naoPaga: false, para: null },
  mesNatural: "2026-10",
  mesDaTela: "2026-10",
  hoje: "2026-10",
  lugar: "no-mes",
  industria: null,
  nomeIndustria: "QUALYPLAST",
};

const NADA = async () => ({});

function montar(pedido: LinhaPedido = PEDIDO) {
  return render(
    <Tabela colunas={colunasDaComissao(true)} larguraMinima="min-w-200" className="tabela-cartoes">
      <LinhaComissao
        pedido={pedido}
        comPercentual
        acoes={{
          acerto: NADA,
          entrega: NADA,
          naoPago: NADA,
          desmarcarNaoPago: NADA,
          parcelas: NADA,
          desfazerParcelas: NADA,
        }}
        enderecoDoMes="/comissoes?mes=__MES__"
      />
    </Tabela>,
  );
}

describe("apuração no celular em pé", () => {
  beforeEach(async () => {
    await page.viewport(390, 844);
  });
  afterEach(async () => {
    await page.viewport(1280, 720);
  });

  test("a linha vira cartão: nada passa da largura, o nome aparece inteiro e cada valor tem rótulo", async () => {
    await montar();

    const tabela = document.querySelector("table")!;
    expect(tabela.getBoundingClientRect().width).toBeLessThanOrEqual(390);
    expect(getComputedStyle(document.querySelector("thead")!).display).toBe("none");

    const cliente = document.querySelector<HTMLElement>('[data-area="cliente"] span')!;
    expect(cliente.scrollWidth).toBeLessThanOrEqual(cliente.clientWidth);

    const previsto = document.querySelector('[data-area="previsto"]')!;
    expect(getComputedStyle(previsto, "::before").content).toBe('"Previsto"');
  });

  test("o botão da linha cabe no cartão, e abre a folha que sobe de baixo com o painel dentro", async () => {
    await montar();

    // No cartão o rótulo é curto: a ação tem um terço da largura, e o botão
    // não pode passar por cima do nome do cliente.
    const botao = page.getByRole("button", { name: "Acertar" });
    const caixaDoBotao = botao.element().getBoundingClientRect();
    const nome = document.querySelector('[data-area="cliente"]')!.getBoundingClientRect();
    expect(caixaDoBotao.right).toBeLessThanOrEqual(390);
    expect(caixaDoBotao.left).toBeGreaterThanOrEqual(nome.right);
    await botao.click();

    const folha = page.getByRole("dialog");
    await expect.element(folha).toBeVisible();
    await expect.element(folha.getByRole("heading", { name: "Acerto do pedido #2300" })).toBeVisible();
    // O resumo do pedido no alto, com a entrega prevista.
    await expect.element(folha.getByText("Entrega prevista")).toBeVisible();
    await expect.element(folha.getByText("Valor da venda", { exact: true })).toBeVisible();

    // As três respostas, uma embaixo da outra e sem passar da folha.
    const caixa = document.querySelector("dialog")!.getBoundingClientRect();
    const respostas = [...document.querySelectorAll('dialog [role="radio"]')].map((r) =>
      r.getBoundingClientRect(),
    );
    expect(respostas).toHaveLength(3);
    for (const [i, resposta] of respostas.entries()) {
      expect(resposta.right).toBeLessThanOrEqual(caixa.right);
      expect(resposta.height).toBeGreaterThanOrEqual(44);
      if (i > 0) expect(resposta.top).toBeGreaterThanOrEqual(respostas[i - 1].bottom);
    }

    // A linha do painel da tela larga não existe aqui.
    expect(document.querySelector("tr[hidden]")).toBeNull();

    // O "Fechar" grande no pé da folha (o X do canto tem o mesmo nome).
    await folha.getByRole("button", { name: "Fechar", exact: true }).last().click();
    await expect.element(folha).not.toBeInTheDocument();
  });

  /*
   * A pílula era "De setembro · pagamento adiado", que não quebra linha: no
   * cartão, a coluna do cliente tem metade da largura, e ela passava por cima
   * do botão "Acertar".
   */
  for (const [caso, pedido, texto, link] of [
    [
      "no mês em que recebe",
      { ...PEDIDO, atraso: { naoPaga: false, para: "2026-12" }, mesDaTela: "2026-12", hoje: "2026-12" },
      "Pagamento adiado",
      "pedido de outubro",
    ],
    [
      "no mês do pedido",
      { ...PEDIDO, atraso: { naoPaga: false, para: "2026-12" }, lugar: "adiada-daqui" },
      "Pagamento adiado",
      "recebe em dezembro",
    ],
  ] as const) {
    test(`o selo do pagamento adiado (${caso}) fica dentro do cartão, inteiro e longe do botão`, async () => {
      await montar(pedido as LinhaPedido);

      const cliente = document.querySelector('[data-area="cliente"]')!.getBoundingClientRect();
      const botao = page.getByRole("button", { name: "Acertar" }).element().getBoundingClientRect();
      const rotulo = page.getByText(texto).element() as HTMLElement;
      const selo = rotulo.closest(".carimbo")!.getBoundingClientRect();
      const caminho = page.getByRole("link", { name: link }).element().getBoundingClientRect();

      for (const caixa of [selo, caminho]) {
        expect(caixa.right).toBeLessThanOrEqual(cliente.right + 0.5);
        expect(caixa.right).toBeLessThanOrEqual(botao.left);
      }
      // E sem reticências: "Recebe em nove…" cabia, mas não dizia mais nada.
      expect(rotulo.scrollWidth).toBeLessThanOrEqual(rotulo.clientWidth);
    });
  }

  test("na folha, “ainda não foi pago” é uma tela só dele, e a grade dos meses abre por cima", async () => {
    await montar();

    await page.getByRole("button", { name: "Acertar" }).click();
    const folha = page.getByRole("dialog", { name: /pedido #2300/ });
    await folha.getByRole("radio", { name: /^Ainda não foi pago/ }).click();

    await expect.element(folha.getByRole("heading", { name: "Ainda não foi pago" })).toBeVisible();
    await expect.element(folha.getByRole("radio", { name: /^Recebi/ })).not.toBeInTheDocument();
    await folha.getByRole("radio", { name: /^Já sei o mês/ }).click();

    // A folha é um <dialog> modal: a grade tem de abrir POR CIMA dela, clicável.
    await folha.getByRole("button", { name: /^A indústria vai pagar em:/ }).click();
    const grade = page.getByRole("dialog", { name: /^Escolher/ });
    await expect.element(grade).toBeVisible();
    const caixa = grade.element().getBoundingClientRect();
    expect(caixa.left).toBeGreaterThanOrEqual(0);
    expect(caixa.right).toBeLessThanOrEqual(390);
    await grade.getByRole("button", { name: "dezembro de 2026" }).click();

    await expect
      .element(folha.getByRole("button", { name: "A indústria vai pagar em: dezembro de 2026" }))
      .toBeVisible();
    // A folha continua aberta: escolher o mês não a fecha.
    await expect.element(folha.getByText(/passa a contar\s+em\s+dezembro de 2026/)).toBeVisible();
  });

  test("no rodapé das parcelas, as ações têm altura de botão e não se encostam", async () => {
    await render(
      <EditorParcelas
        venda="9000"
        percentual="3"
        percentualPreposto={null}
        dataBase="2026-10-02"
        prazoSugerido={null}
        fechamento=""
        atuais={[
          { vencimento: "2026-10-08", valor: "3.000,00" },
          { vencimento: "2026-10-22", valor: "3.000,00" },
          { vencimento: "2026-11-05", valor: "3.000,00" },
        ]}
        salvar={async () => ({})}
        desfazer={async () => ({})}
        aoFechar={() => {}}
      />,
    );

    const caixas = ["Adicionar parcela", "Cancelar", "Desfazer parcelamento"].map((nome) =>
      page.getByRole("button", { name: nome }).element().getBoundingClientRect(),
    );
    for (const caixa of caixas) expect(caixa.height).toBeGreaterThanOrEqual(44);
    // Um embaixo do outro, com folga — e o desfazer por último, afastado.
    const [mais, cancelar, desfazer] = caixas;
    expect(cancelar.top - mais.bottom).toBeGreaterThanOrEqual(8);
    expect(desfazer.top - cancelar.bottom).toBeGreaterThanOrEqual(8);
  });

  test("o parcelamento cabe na folha: nenhuma parcela fica para o lado", async () => {
    await montar();

    await page.getByRole("button", { name: "Acertar" }).click();
    const folha = page.getByRole("dialog");
    await folha.getByRole("radio", { name: /^Recebo em parcelas/ }).click();
    await folha.getByRole("radio", { name: /^Por dias depois da entrega/ }).click();
    // Com vírgula, como se digita no teclado do iPhone.
    await folha.getByLabelText(/^Dias a partir da entrega/).fill("28,35,42");
    await folha.getByRole("button", { name: "Dividir em partes iguais" }).click();

    await expect.element(folha.getByText("restante")).toBeVisible();
    const caixa = document.querySelector("dialog")!.getBoundingClientRect();
    const parcelas = [...document.querySelectorAll("dialog ol > li")];
    expect(parcelas).toHaveLength(3);
    for (const parcela of parcelas) {
      expect(parcela.scrollWidth).toBeLessThanOrEqual(parcela.clientWidth);
      expect(parcela.getBoundingClientRect().right).toBeLessThanOrEqual(caixa.right);
    }
  });
});
