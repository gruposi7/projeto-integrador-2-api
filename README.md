# Projeto Integrador 2

Usuários padrão
Renato: renato@email.com
Guilherme: guilherme@email.com
Senhas padrão
Renato: renato123
Guilherme: guilherme123

## Configuração do Supabase

Execute `api/sql/rls-account-functions.sql` no SQL Editor do projeto Supabase antes de publicar a API. O script mantém o RLS ativo, fornece funções limitadas para cadastro e login, libera apenas a leitura pública dos pontos turísticos e das notas das avaliações e adiciona as funções protegidas da recuperação de senha.

Para a recuperação funcionar em produção, configure `SUPABASE_SECRET_KEY` somente no ambiente da API (Vercel) e `APP_BASE_URL` com a URL completa da interface publicada, incluindo o caminho do GitHub Pages. A chave secreta é usada apenas pelo servidor para chamar as funções de recuperação; nunca a coloque na interface.

## Administração

Após validar o login de administrador, a API emite uma sessão assinada com validade de uma hora. A interface guarda o token apenas na sessão do navegador e o envia como `Bearer` ao criar, editar ou remover pontos turísticos. A API valida o token antes de cada alteração e usa `SUPABASE_SECRET_KEY` somente no servidor para gravar com o RLS ativo; não habilite gravações públicas nas tabelas.

