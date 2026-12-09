-- A nota fiscal de serviço (NFS-e) da comissão: o escritório de representação
-- fatura a comissão do mês para cada indústria. Só no Solo e no Max — no plano
-- Fornecedor quem paga é o cliente, e não há comissão a faturar.
--
-- O cadastro do emitente fica numa tabela à parte, e não na "organizacao": é
-- dado fiscal, só do administrador, e a maioria dos escritórios nunca o
-- preenche.

-- CreateEnum
CREATE TYPE "RegimeFiscal" AS ENUM ('MEI', 'SIMPLES', 'OUTRO');

-- CreateEnum
CREATE TYPE "StatusNotaFiscal" AS ENUM ('PROCESSANDO', 'AUTORIZADA', 'RECUSADA', 'CANCELADA');

-- CreateTable
CREATE TABLE "configuracao_fiscal" (
    "id" UUID NOT NULL,
    "organizacaoId" UUID NOT NULL,
    "cnpj" TEXT NOT NULL,
    "razaoSocial" TEXT NOT NULL,
    "inscricaoMunicipal" TEXT,
    "email" TEXT NOT NULL,
    "telefone" TEXT,
    "cep" TEXT NOT NULL,
    "endereco" TEXT NOT NULL,
    "numero" TEXT NOT NULL,
    "complemento" TEXT,
    "bairro" TEXT NOT NULL,
    "municipio" TEXT NOT NULL,
    "uf" VARCHAR(2) NOT NULL,
    "municipioIbge" VARCHAR(7) NOT NULL,
    "regime" "RegimeFiscal" NOT NULL,
    "codigoServico" VARCHAR(6) NOT NULL DEFAULT '100901',
    "aliquotaIss" DECIMAL(5,2),
    "serie" VARCHAR(5) NOT NULL DEFAULT '1',
    "certificadoValidoAte" TIMESTAMP(3),
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "configuracao_fiscal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "nota_fiscal" (
    "id" UUID NOT NULL,
    "organizacaoId" UUID NOT NULL,
    "fornecedorId" UUID NOT NULL,
    "competencia" VARCHAR(7) NOT NULL,
    "valor" DECIMAL(14,2) NOT NULL,
    "descricao" TEXT NOT NULL,
    "status" "StatusNotaFiscal" NOT NULL DEFAULT 'PROCESSANDO',
    "ambiente" VARCHAR(11) NOT NULL,
    "idProvedor" TEXT,
    "numero" TEXT,
    "codigoVerificacao" TEXT,
    "linkUrl" TEXT,
    "motivo" TEXT,
    "xml" BYTEA,
    "emitidaEm" TIMESTAMP(3),
    "canceladaEm" TIMESTAMP(3),
    "emitidaPorId" UUID,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "nota_fiscal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "configuracao_fiscal_organizacaoId_key" ON "configuracao_fiscal"("organizacaoId");

-- CreateIndex
CREATE UNIQUE INDEX "nota_fiscal_idProvedor_key" ON "nota_fiscal"("idProvedor");

-- CreateIndex
CREATE INDEX "nota_fiscal_organizacaoId_competencia_idx" ON "nota_fiscal"("organizacaoId", "competencia");

-- CreateIndex
CREATE INDEX "nota_fiscal_fornecedorId_competencia_idx" ON "nota_fiscal"("fornecedorId", "competencia");

-- AddForeignKey
ALTER TABLE "configuracao_fiscal" ADD CONSTRAINT "configuracao_fiscal_organizacaoId_fkey" FOREIGN KEY ("organizacaoId") REFERENCES "organizacao"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nota_fiscal" ADD CONSTRAINT "nota_fiscal_organizacaoId_fkey" FOREIGN KEY ("organizacaoId") REFERENCES "organizacao"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nota_fiscal" ADD CONSTRAINT "nota_fiscal_fornecedorId_fkey" FOREIGN KEY ("fornecedorId") REFERENCES "fornecedor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nota_fiscal" ADD CONSTRAINT "nota_fiscal_emitidaPorId_fkey" FOREIGN KEY ("emitidaPorId") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- O que a tela não deixa passar também não passa aqui.
ALTER TABLE "configuracao_fiscal"
  ADD CONSTRAINT "configuracao_fiscal_codigo_servico" CHECK ("codigoServico" ~ '^\d{4}(\d{2})?$'),
  ADD CONSTRAINT "configuracao_fiscal_municipio_ibge" CHECK ("municipioIbge" ~ '^\d{7}$'),
  ADD CONSTRAINT "configuracao_fiscal_cep" CHECK ("cep" ~ '^\d{8}$'),
  ADD CONSTRAINT "configuracao_fiscal_aliquota" CHECK ("aliquotaIss" IS NULL OR ("aliquotaIss" > 0 AND "aliquotaIss" <= 5));

ALTER TABLE "nota_fiscal"
  ADD CONSTRAINT "nota_fiscal_valor_positivo" CHECK ("valor" > 0),
  ADD CONSTRAINT "nota_fiscal_competencia" CHECK ("competencia" ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  ADD CONSTRAINT "nota_fiscal_ambiente" CHECK ("ambiente" IN ('homologacao', 'producao'));

-- Só o administrador: a comissão é do escritório, e o preposto não vê o que a
-- indústria paga à casa. Leitura e escrita na mesma policy.
--
-- A nota aponta para uma indústria DO MESMO escritório: a chave estrangeira só
-- confere que ela existe. O EXISTS passa pela policy da indústria, que já
-- limita ao escritório da sessão.
ALTER TABLE "configuracao_fiscal" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "configuracao_fiscal" FORCE ROW LEVEL SECURITY;
CREATE POLICY so_do_administrador ON "configuracao_fiscal"
  FOR ALL
  USING (app_bypass_rls() OR ("organizacaoId" = app_organizacao_id() AND app_e_admin()))
  WITH CHECK (app_bypass_rls() OR ("organizacaoId" = app_organizacao_id() AND app_e_admin()));

ALTER TABLE "nota_fiscal" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "nota_fiscal" FORCE ROW LEVEL SECURITY;
CREATE POLICY so_do_administrador ON "nota_fiscal"
  FOR ALL
  USING (app_bypass_rls() OR ("organizacaoId" = app_organizacao_id() AND app_e_admin()))
  WITH CHECK (app_bypass_rls() OR (
    "organizacaoId" = app_organizacao_id()
    AND app_e_admin()
    AND EXISTS (SELECT 1 FROM "fornecedor" f WHERE f."id" = "fornecedorId")));
