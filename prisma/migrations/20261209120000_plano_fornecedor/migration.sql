-- ---------------------------------------------------------------------------
-- O plano Fornecedor
-- ---------------------------------------------------------------------------

-- A indústria que vende a própria produção com uma equipe de vendedores. As
-- regras que falam do valor novo ficam na migration seguinte: um valor novo de
-- enum só pode ser usado depois do commit de quem o criou.
-- AlterEnum
ALTER TYPE "Plano" ADD VALUE 'FORNECEDOR';

-- Quem cadastrou o produto. No plano Fornecedor o vendedor também cadastra, e
-- altera e exclui só o que ele criou; vazio é do escritório — todo produto de
-- antes desta migration, que continua só do administrador.
-- AlterTable
ALTER TABLE "produto" ADD COLUMN "criadoPorId" UUID;

-- CreateIndex
CREATE INDEX "produto_criadoPorId_idx" ON "produto"("criadoPorId");

-- AddForeignKey
ALTER TABLE "produto" ADD CONSTRAINT "produto_criadoPorId_fkey" FOREIGN KEY ("criadoPorId") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
