-- ---------------------------------------------------------------------------
-- As regras do plano Fornecedor
-- ---------------------------------------------------------------------------

-- O plano Fornecedor é o Max com três diferenças, e as três moram no banco
-- além da tela:
--   1. o vendedor (usuário REPRESENTANTE, como o preposto) também cadastra
--      cliente e produto — o cliente que ele cria nasce na carteira dele, e o
--      produto que ele cria só ele (e o administrador) altera;
--   2. o escritório tem UMA indústria só, que é ele mesmo;
--   3. a comissão é a fatia do vendedor sobre a venda — essa não precisa de
--      regra aqui: o pedido nasce com 100% de comissão e o rateio que já existe
--      faz o resto.
--
-- Nada abaixo afrouxa regra do Solo ou do Max: toda exceção pergunta antes se
-- o escritório é Fornecedor.

-- O plano do escritório desta requisição. SECURITY DEFINER pelo motivo de
-- sempre, e — como as outras — sem fixar parâmetro `app.*`: só lê o escritório
-- que o próprio contexto já aponta, que a policy de `organizacao` deixa ler.
CREATE OR REPLACE FUNCTION app_plano_fornecedor() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT EXISTS (
    SELECT 1 FROM "organizacao"
    WHERE "id" = app_organizacao_id() AND "plano" = 'FORNECEDOR')
$fn$;

-- ---------------------------------------------------------------------------
-- O vendedor é um usuário REPRESENTANTE
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION usuario_exige_plus() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
BEGIN
  IF NEW."papel" = 'REPRESENTANTE' AND NOT EXISTS (
    SELECT 1 FROM "organizacao" o
    WHERE o."id" = NEW."organizacaoId" AND o."plano" IN ('PLUS', 'FORNECEDOR')
  ) THEN
    RAISE EXCEPTION 'Preposto exige o plano Max ou o Fornecedor.'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$fn$;

-- ---------------------------------------------------------------------------
-- Cliente
-- ---------------------------------------------------------------------------

-- Ler: o vendedor do plano Fornecedor também lê o cliente que ele cadastrou.
-- É o que deixa o cadastro nascer na carteira dele: o vínculo (abaixo) confere
-- que o cliente é dele LENDO o cliente, e no banco da AWS nem a função
-- SECURITY DEFINER escapa do RLS — sem esta linha, o cliente recém-criado
-- seria invisível a quem o criou, e o vínculo, recusado. Também cobre o
-- cadastro cujo vínculo falhou: ele não some de quem o criou.
DROP POLICY tenant_isolation ON "cliente";
CREATE POLICY tenant_isolation ON "cliente"
  FOR SELECT
  USING (app_bypass_rls() OR (
    "organizacaoId" = app_organizacao_id()
    AND (app_e_admin() OR app_atende_cliente("id")
         OR (app_plano_fornecedor() AND "criadoPorId" = app_usuario_id())
         OR EXISTS (SELECT 1 FROM "pedido" p WHERE p."clienteId" = "cliente"."id")
         OR EXISTS (SELECT 1 FROM "orcamento" o WHERE o."clienteId" = "cliente"."id"))));

-- Cadastrar e alterar: no plano Fornecedor, o vendedor também. Quem ele pode
-- alterar continua decidido pela policy permissiva — só o cliente que atende.
-- Excluir: só o que ele mesmo cadastrou (e atende).
DROP POLICY cadastro_so_do_admin_insert ON "cliente";
DROP POLICY cadastro_so_do_admin_update ON "cliente";
DROP POLICY cadastro_so_do_admin_delete ON "cliente";
CREATE POLICY cadastro_do_admin_ou_vendedor_insert ON "cliente" AS RESTRICTIVE FOR INSERT
  WITH CHECK (app_bypass_rls() OR app_e_admin() OR app_plano_fornecedor());
CREATE POLICY cadastro_do_admin_ou_vendedor_update ON "cliente" AS RESTRICTIVE FOR UPDATE
  USING (app_bypass_rls() OR app_e_admin() OR app_plano_fornecedor());
CREATE POLICY cadastro_do_admin_ou_vendedor_delete ON "cliente" AS RESTRICTIVE FOR DELETE
  USING (app_bypass_rls() OR app_e_admin()
         OR (app_plano_fornecedor() AND "criadoPorId" = app_usuario_id()));

-- O vínculo: o vendedor do plano Fornecedor se vincula — só a si mesmo, e só ao
-- cliente que ele cadastrou. Sem a segunda condição, se vincularia a qualquer
-- cliente cujo id soubesse. Desvincular continua só do administrador.
CREATE OR REPLACE FUNCTION app_pode_vincular_cliente(cliente_id uuid, usuario_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT EXISTS (
    SELECT 1 FROM "cliente" c
    WHERE c."id" = cliente_id
      AND c."organizacaoId" = app_organizacao_id()
      AND (app_e_admin()
           OR (app_plano_fornecedor()
               AND usuario_id = app_usuario_id()
               AND c."criadoPorId" = app_usuario_id())))
  AND EXISTS (
    SELECT 1 FROM "usuario" u
    WHERE u."id" = usuario_id
      AND u."organizacaoId" = app_organizacao_id()
      AND u."papel" = 'REPRESENTANTE')
$fn$;

DROP POLICY cadastro_so_do_admin_insert ON "cliente_preposto";
CREATE POLICY cadastro_do_admin_ou_vendedor_insert ON "cliente_preposto" AS RESTRICTIVE FOR INSERT
  WITH CHECK (app_bypass_rls() OR app_e_admin() OR app_plano_fornecedor());

-- O administrador tirou o cliente do vendedor que o cadastrou: o cliente
-- deixa de ser "dele" também pelo autor. Sem isto, a leitura por `criadoPorId`
-- (acima) o deixaria ver para sempre o cliente que passou a outro vendedor.
-- Só no plano Fornecedor — no Max o autor não dá acesso a nada, e apagá-lo
-- seria só perder a informação.
CREATE OR REPLACE FUNCTION app_cliente_deixa_o_autor() RETURNS trigger
LANGUAGE plpgsql AS $fn$
BEGIN
  IF app_plano_fornecedor() THEN
    UPDATE "cliente" SET "criadoPorId" = NULL
    WHERE "id" = OLD."clienteId" AND "criadoPorId" = OLD."usuarioId";
  END IF;

  RETURN OLD;
END
$fn$;

CREATE TRIGGER cliente_deixa_o_autor
  AFTER DELETE ON "cliente_preposto"
  FOR EACH ROW EXECUTE FUNCTION app_cliente_deixa_o_autor();

-- ---------------------------------------------------------------------------
-- Produto
-- ---------------------------------------------------------------------------

-- O vendedor do plano Fornecedor cadastra produto em nome próprio, e altera e
-- exclui só o que cadastrou. A policy de UPDATE sem WITH CHECK usa o USING
-- também na linha nova: ninguém passa o produto para o nome de outro.
-- O que ele VÊ continua com a policy que já existe (indústria e cliente).
DROP POLICY cadastro_so_do_admin_insert ON "produto";
DROP POLICY cadastro_so_do_admin_update ON "produto";
DROP POLICY cadastro_so_do_admin_delete ON "produto";
CREATE POLICY cadastro_do_admin_ou_autor_insert ON "produto" AS RESTRICTIVE FOR INSERT
  WITH CHECK (app_bypass_rls() OR app_e_admin()
              OR (app_plano_fornecedor() AND "criadoPorId" = app_usuario_id()));
CREATE POLICY cadastro_do_admin_ou_autor_update ON "produto" AS RESTRICTIVE FOR UPDATE
  USING (app_bypass_rls() OR app_e_admin()
         OR (app_plano_fornecedor() AND "criadoPorId" = app_usuario_id()));
CREATE POLICY cadastro_do_admin_ou_autor_delete ON "produto" AS RESTRICTIVE FOR DELETE
  USING (app_bypass_rls() OR app_e_admin()
         OR (app_plano_fornecedor() AND "criadoPorId" = app_usuario_id()));

-- Os aditivos seguem o dono do produto.
DROP POLICY cadastro_so_do_admin_insert ON "produto_aditivo";
DROP POLICY cadastro_so_do_admin_update ON "produto_aditivo";
DROP POLICY cadastro_so_do_admin_delete ON "produto_aditivo";
CREATE POLICY cadastro_do_admin_ou_autor_insert ON "produto_aditivo" AS RESTRICTIVE FOR INSERT
  WITH CHECK (app_bypass_rls() OR app_e_admin() OR (app_plano_fornecedor() AND EXISTS (
    SELECT 1 FROM "produto" p
    WHERE p."id" = "produto_aditivo"."produtoId" AND p."criadoPorId" = app_usuario_id())));
CREATE POLICY cadastro_do_admin_ou_autor_update ON "produto_aditivo" AS RESTRICTIVE FOR UPDATE
  USING (app_bypass_rls() OR app_e_admin() OR (app_plano_fornecedor() AND EXISTS (
    SELECT 1 FROM "produto" p
    WHERE p."id" = "produto_aditivo"."produtoId" AND p."criadoPorId" = app_usuario_id())));
CREATE POLICY cadastro_do_admin_ou_autor_delete ON "produto_aditivo" AS RESTRICTIVE FOR DELETE
  USING (app_bypass_rls() OR app_e_admin() OR (app_plano_fornecedor() AND EXISTS (
    SELECT 1 FROM "produto" p
    WHERE p."id" = "produto_aditivo"."produtoId" AND p."criadoPorId" = app_usuario_id())));

-- ---------------------------------------------------------------------------
-- A indústria única
-- ---------------------------------------------------------------------------

-- No plano Fornecedor o escritório É a indústria: ela nasce no cadastro, com o
-- nome do escritório, e é a única. Uma segunda é recusada — vale até para o
-- cliente administrativo, porque é regra do negócio e não de quem pede. Excluir
-- é recusado a quem atende requisição; o administrativo passa, para que
-- apagar o escritório inteiro (que leva a indústria em cascata) continue
-- funcionando.
--
-- SECURITY DEFINER para enxergar o plano e as outras indústrias do escritório
-- mesmo de onde o RLS esconderia; só lê, e o search_path é fixado.
CREATE OR REPLACE FUNCTION app_industria_unica() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
BEGIN
  -- NEW não existe no DELETE, nem OLD no INSERT: cada ramo lê só o seu.
  IF TG_OP = 'INSERT' THEN
    IF EXISTS (
      SELECT 1 FROM "organizacao" o
      WHERE o."id" = NEW."organizacaoId" AND o."plano" = 'FORNECEDOR'
    ) AND EXISTS (
      SELECT 1 FROM "fornecedor" f WHERE f."organizacaoId" = NEW."organizacaoId"
    ) THEN
      RAISE EXCEPTION 'No plano Fornecedor o escritório tem uma indústria só.'
        USING ERRCODE = 'check_violation';
    END IF;

    RETURN NEW;
  END IF;

  IF NOT app_bypass_rls() AND EXISTS (
    SELECT 1 FROM "organizacao" o
    WHERE o."id" = OLD."organizacaoId" AND o."plano" = 'FORNECEDOR'
  ) THEN
    RAISE EXCEPTION 'No plano Fornecedor a indústria é o próprio escritório e não se exclui.'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN OLD;
END
$fn$;

CREATE TRIGGER industria_unica
  BEFORE INSERT OR DELETE ON "fornecedor"
  FOR EACH ROW EXECUTE FUNCTION app_industria_unica();
