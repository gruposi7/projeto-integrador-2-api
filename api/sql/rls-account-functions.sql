CREATE OR REPLACE FUNCTION mydb.api_registrar_usuario(
  p_nome text,
  p_email text,
  p_senha_hash text
)
RETURNS TABLE (
  idusuarios integer,
  nome varchar,
  email varchar
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $function$
  INSERT INTO mydb.usuarios AS u (nome, email, senha)
  VALUES (btrim(p_nome), lower(btrim(p_email)), p_senha_hash)
  RETURNING u.idusuarios, u.nome, u.email;
$function$;

REVOKE ALL ON FUNCTION mydb.api_registrar_usuario(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION mydb.api_registrar_usuario(text, text, text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION mydb.api_autenticar_conta(
  p_email text,
  p_senha_hash text
)
RETURNS TABLE (
  tipo text,
  id integer,
  nome varchar,
  email varchar
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  RETURN QUERY
  SELECT 'admin'::text, a.idadmin, a.nome, a.email
  FROM mydb.administradores AS a
  WHERE lower(btrim(a.email)) = lower(btrim(p_email))
    AND a.senha = p_senha_hash
  LIMIT 1;

  IF FOUND THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT 'usuario'::text, u.idusuarios, u.nome, u.email
  FROM mydb.usuarios AS u
  WHERE lower(btrim(u.email)) = lower(btrim(p_email))
    AND u.senha = p_senha_hash
  LIMIT 1;
END;
$function$;

REVOKE ALL ON FUNCTION mydb.api_autenticar_conta(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION mydb.api_autenticar_conta(text, text) TO anon, authenticated;

DROP POLICY IF EXISTS "Public can read tourist points" ON mydb.pontos_turisticos;
CREATE POLICY "Public can read tourist points"
  ON mydb.pontos_turisticos
  FOR SELECT
  TO anon, authenticated
  USING (true);

REVOKE SELECT ON TABLE mydb.avaliacoes FROM anon, authenticated;
GRANT SELECT (nota, ponto_id) ON TABLE mydb.avaliacoes TO anon, authenticated;

DROP POLICY IF EXISTS "Public can read review scores" ON mydb.avaliacoes;
CREATE POLICY "Public can read review scores"
  ON mydb.avaliacoes
  FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE OR REPLACE FUNCTION mydb.api_emitir_token_recuperacao(
  p_email text,
  p_token_hash text
)
RETURNS TABLE (email varchar)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  UPDATE mydb.usuarios AS u
  SET token_recuperacao = p_token_hash,
      token_expira_em = (now() AT TIME ZONE 'UTC') + interval '1 hour'
  WHERE lower(btrim(u.email)) = lower(btrim(p_email))
  RETURNING u.email INTO email;

  IF FOUND THEN
    RETURN NEXT;
    RETURN;
  END IF;

  UPDATE mydb.administradores AS a
  SET token_recuperacao = p_token_hash,
      token_expira_em = (now() AT TIME ZONE 'UTC') + interval '1 hour'
  WHERE lower(btrim(a.email)) = lower(btrim(p_email))
  RETURNING a.email INTO email;

  IF FOUND THEN
    RETURN NEXT;
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION mydb.api_emitir_token_recuperacao(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION mydb.api_emitir_token_recuperacao(text, text) TO service_role;

CREATE OR REPLACE FUNCTION mydb.api_limpar_token_recuperacao(p_token_hash text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $function$
  UPDATE mydb.usuarios
  SET token_recuperacao = NULL, token_expira_em = NULL
  WHERE token_recuperacao = p_token_hash;

  UPDATE mydb.administradores
  SET token_recuperacao = NULL, token_expira_em = NULL
  WHERE token_recuperacao = p_token_hash;
$function$;

REVOKE ALL ON FUNCTION mydb.api_limpar_token_recuperacao(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION mydb.api_limpar_token_recuperacao(text) TO service_role;

CREATE OR REPLACE FUNCTION mydb.api_redefinir_senha(
  p_token_hash text,
  p_senha_hash text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  linhas_atualizadas integer;
BEGIN
  UPDATE mydb.usuarios AS u
  SET senha = p_senha_hash,
      token_recuperacao = NULL,
      token_expira_em = NULL
  WHERE u.token_recuperacao = p_token_hash
    AND u.token_expira_em > (now() AT TIME ZONE 'UTC');

  GET DIAGNOSTICS linhas_atualizadas = ROW_COUNT;
  IF linhas_atualizadas > 0 THEN
    RETURN true;
  END IF;

  UPDATE mydb.administradores AS a
  SET senha = p_senha_hash,
      token_recuperacao = NULL,
      token_expira_em = NULL
  WHERE a.token_recuperacao = p_token_hash
    AND a.token_expira_em > (now() AT TIME ZONE 'UTC');

  GET DIAGNOSTICS linhas_atualizadas = ROW_COUNT;
  RETURN linhas_atualizadas > 0;
END;
$function$;

REVOKE ALL ON FUNCTION mydb.api_redefinir_senha(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION mydb.api_redefinir_senha(text, text) TO service_role;
