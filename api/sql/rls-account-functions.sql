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
