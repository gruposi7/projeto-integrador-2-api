require('dotenv').config();
const express = require('express');
const cors = require('cors');
const crypto = require('crypto');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');

const app = express();
const PORT = process.env.PORT || 3000;
const APP_BASE_URL = process.env.APP_BASE_URL || 'https://projeto-integrador-2-ui.vercel.app';
const EMAILJS_SERVICE_ID = process.env.EMAILJS_SERVICE_ID;
const EMAILJS_TEMPLATE_ID = process.env.EMAILJS_TEMPLATE_ID;
const EMAILJS_PUBLIC_KEY = process.env.EMAILJS_PUBLIC_KEY;
const EMAILJS_PRIVATE_KEY = process.env.EMAILJS_PRIVATE_KEY;

app.use(cors());
app.use(express.json());
app.use(express.static(__dirname));
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_PUBLISHABLE_KEY
  || process.env.SUPABASE_ANON_KEY
  || process.env.SUPABASE_SECRET_KEY
  || process.env.SUPABASE_SERVICE_ROLE_KEY;
const serviceKey = process.env.SUPABASE_SECRET_KEY;

if (!supabaseUrl || !supabaseKey) {
  console.error('VariÃ¡veis de ambiente do Supabase nÃ£o encontradas. Verifique .env');
}

const supabase = createClient(supabaseUrl, supabaseKey, {
  db: {
    schema: 'mydb',
  },
  auth: {
    persistSession: false,
    autoRefreshToken: false,
  },
});

const serviceSupabase = supabaseUrl && serviceKey
  ? createClient(supabaseUrl, serviceKey, {
    db: { schema: 'mydb' },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  : null;
const adminSessionSecret = serviceKey
  ? crypto.createHmac('sha256', serviceKey).update('desbravando-admin-session-v1').digest()
  : null;
const adminSessionHeader = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
const ADMIN_SESSION_TTL_SECONDS = 60 * 60;

function hashSenha(senha) {
  return crypto.createHash('sha256').update(String(senha)).digest('hex');
}

function hashTokenRecuperacao(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function normalizarEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function criarSessaoAdmin(conta) {
  const criadoEm = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(JSON.stringify({
    sub: String(conta.id),
    role: 'admin',
    iat: criadoEm,
    exp: criadoEm + ADMIN_SESSION_TTL_SECONDS,
  })).toString('base64url');
  const mensagem = `${adminSessionHeader}.${payload}`;
  const assinatura = crypto.createHmac('sha256', adminSessionSecret).update(mensagem).digest('base64url');
  return `${mensagem}.${assinatura}`;
}

function validarSessaoAdmin(token) {
  if (!adminSessionSecret || typeof token !== 'string') return null;

  const partes = token.split('.');
  if (partes.length !== 3 || partes[0] !== adminSessionHeader) return null;

  const mensagem = `${partes[0]}.${partes[1]}`;
  const assinaturaEsperada = crypto.createHmac('sha256', adminSessionSecret).update(mensagem).digest();
  const assinaturaRecebida = Buffer.from(partes[2], 'base64url');
  if (assinaturaRecebida.length !== assinaturaEsperada.length
    || !crypto.timingSafeEqual(assinaturaRecebida, assinaturaEsperada)) {
    return null;
  }

  let payload;
  try {
    payload = JSON.parse(Buffer.from(partes[1], 'base64url').toString('utf8'));
  } catch (error) {
    return null;
  }

  const agora = Math.floor(Date.now() / 1000);
  if (payload.role !== 'admin'
    || typeof payload.sub !== 'string'
    || !/^\d+$/.test(payload.sub)
    || !Number.isSafeInteger(payload.exp)
    || payload.exp <= agora) {
    return null;
  }

  return payload;
}

function exigirSessaoAdmin(req, res, next) {
  if (!adminSessionSecret) {
    return res.status(503).json({ message: 'Sessões administrativas indisponíveis no servidor.' });
  }

  const correspondencia = /^Bearer\s+(\S+)$/i.exec(req.get('authorization') || '');
  const sessao = correspondencia ? validarSessaoAdmin(correspondencia[1]) : null;
  if (!sessao) {
    return res.status(401).json({ message: 'Sessão administrativa inválida ou expirada.' });
  }

  req.adminSession = sessao;
  return next();
}

async function enviarEmailRecuperacao(email, token) {
  const linkRecuperacao = new URL(APP_BASE_URL);
  linkRecuperacao.searchParams.set('token', token);

  const resposta = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      service_id: EMAILJS_SERVICE_ID,
      template_id: EMAILJS_TEMPLATE_ID,
      user_id: EMAILJS_PUBLIC_KEY,
      accessToken: EMAILJS_PRIVATE_KEY,
      template_params: {
        to_email: email,
        reset_link: linkRecuperacao.href,
      },
    }),
  });

  if (!resposta.ok) {
    const detalhe = await resposta.text();
    throw new Error(`EmailJS respondeu com HTTP ${resposta.status}: ${detalhe}`);
  }
}

app.get('/api/health', (req, res) => {
  res.json({ ok: true, message: 'API funcionando' });
});

app.post('/api/login', async (req, res) => {
  try {
    const { email, senha } = req.body;

    if (!email || !senha) {
      return res.status(400).json({ success: false, message: 'Email e senha sÃ£o obrigatÃ³rios.' });
    }

    const emailNormalizado = normalizarEmail(email);
    const senhaHash = hashSenha(senha);
    const { data: contas, error } = await supabase.rpc('api_autenticar_conta', {
      p_email: emailNormalizado,
      p_senha_hash: senhaHash,
    });

    if (error) {
      console.error('Erro ao autenticar conta:', error);
      return res.status(503).json({ success: false, message: 'Banco de dados indisponÃ­vel. Verifique o schema exposto no Supabase.' });
    }

    const conta = contas?.[0];
    if (!conta) {
      return res.status(401).json({ success: false, message: 'Email ou senha incorretos.' });
    }

    const resposta = {
      success: true,
      tipo: conta.tipo,
      usuario: {
        id: conta.id,
        nome: conta.nome,
        email: conta.email,
      },
    };

    if (conta.tipo === 'admin') {
      if (!adminSessionSecret) {
        return res.status(503).json({ success: false, message: 'Sessão administrativa indisponível no servidor.' });
      }
      resposta.adminSessionToken = criarSessaoAdmin(conta);
    }

    return res.json(resposta);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ success: false, message: 'Erro ao autenticar.' });
  }
});

app.post('/api/register', async (req, res) => {
  try {
    const { nome, email, senha } = req.body;

    if (!nome || !email || !senha) {
      return res.status(400).json({ success: false, message: 'Nome, email e senha sÃ£o obrigatÃ³rios.' });
    }

    if (String(senha).length < 6) {
      return res.status(400).json({ success: false, message: 'A senha deve ter no mÃ­nimo 6 caracteres.' });
    }

    const emailNormalizado = normalizarEmail(email);

    const { data, error } = await supabase.rpc('api_registrar_usuario', {
      p_nome: String(nome).trim(),
      p_email: emailNormalizado,
      p_senha_hash: hashSenha(senha),
    });
    if (error) {
      if (error.code === '23505') {
        return res.status(409).json({ success: false, message: 'Este email jÃ¡ estÃ¡ cadastrado.' });
      }
      throw error;
    }

    const usuarioCriado = data?.[0];
    if (!usuarioCriado) {
      throw new Error('A funÃ§Ã£o de cadastro nÃ£o retornou o usuÃ¡rio criado.');
    }

    return res.status(201).json({
      success: true,
      message: 'UsuÃ¡rio criado com sucesso.',
      usuario: usuarioCriado,
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ success: false, message: 'Erro ao cadastrar usuÃ¡rio.' });
  }
});

app.post('/api/forgot-password', async (req, res) => {
  try {
    const { email } = req.body;

    if (!email) {
      return res.status(400).json({ success: false, message: 'Email obrigatÃ³rio.' });
    }

    if (!EMAILJS_SERVICE_ID || !EMAILJS_TEMPLATE_ID || !EMAILJS_PUBLIC_KEY || !EMAILJS_PRIVATE_KEY || !APP_BASE_URL) {
      return res.status(503).json({
        success: false,
        message: 'O envio de email nÃ£o estÃ¡ configurado no servidor.',
      });
    }
    if (!serviceSupabase) {
      return res.status(503).json({
        success: false,
        message: 'A recuperaÃ§Ã£o de senha nÃ£o estÃ¡ configurada no servidor.',
      });
    }

    const emailNormalizado = normalizarEmail(email);
    const token = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashTokenRecuperacao(token);
    const { data: contas, error: erroToken } = await serviceSupabase.rpc('api_emitir_token_recuperacao', {
      p_email: emailNormalizado,
      p_token_hash: tokenHash,
    });
    if (erroToken) throw erroToken;

    const conta = contas?.[0];
    if (conta) {
      try {
        await enviarEmailRecuperacao(conta.email, token);
      } catch (erroEmail) {
        const { error: erroLimpeza } = await serviceSupabase.rpc('api_limpar_token_recuperacao', {
          p_token_hash: tokenHash,
        });
        if (erroLimpeza) {
          console.error('Erro ao limpar token após falha no envio do email:', erroLimpeza);
        }
        throw erroEmail;
      }
    }

    return res.json({
      success: true,
      message: 'Se o email estiver cadastrado, enviaremos um link de recuperaÃ§Ã£o.',
    });
  } catch (error) {
    console.error(error);
    return res.status(503).json({ success: false, message: 'NÃ£o foi possÃ­vel enviar o email de recuperaÃ§Ã£o.' });
  }
});

app.post('/api/reset-password', async (req, res) => {
  try {
    const { token, novaSenha } = req.body;

    if (!token || !novaSenha) {
      return res.status(400).json({ success: false, message: 'Token e nova senha sÃ£o obrigatÃ³rios.' });
    }

    if (String(novaSenha).length < 6) {
      return res.status(400).json({ success: false, message: 'A nova senha deve ter no mÃ­nimo 6 caracteres.' });
    }

    if (!serviceSupabase) {
      return res.status(503).json({
        success: false,
        message: 'A recuperaÃ§Ã£o de senha nÃ£o estÃ¡ configurada no servidor.',
      });
    }

    const { data: atualizado, error } = await serviceSupabase.rpc('api_redefinir_senha', {
      p_token_hash: hashTokenRecuperacao(token),
      p_senha_hash: hashSenha(novaSenha),
    });
    if (error) throw error;

    if (atualizado) {
      return res.json({ success: true, message: 'Senha atualizada com sucesso.' });
    }

    return res.status(400).json({ success: false, message: 'Token invÃ¡lido ou expirado.' });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ success: false, message: 'Erro ao redefinir senha.' });
  }
});

app.get('/api/pontos', async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('pontos_turisticos')
      .select('*')
      .order('idpontos_turisticos', { ascending: true });

    if (error) throw error;
    return res.json(data);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: 'Erro ao buscar pontos turÃ­sticos.' });
  }
});

app.post('/api/pontos', exigirSessaoAdmin, async (req, res) => {
  try {
    if (!serviceSupabase) {
      return res.status(503).json({ message: 'Operações administrativas indisponíveis no servidor.' });
    }

    const { nome, foto, descricao, localizacao } = req.body;
    if (!nome || !descricao || !localizacao) {
      return res.status(400).json({ message: 'Nome, descriÃ§Ã£o e localizaÃ§Ã£o sÃ£o obrigatÃ³rios.' });
    }

    const { data, error } = await serviceSupabase
      .from('pontos_turisticos')
      .insert({ nome, foto: foto || null, descricao, endereco: localizacao })
      .select()
      .single();

    if (error) throw error;
    return res.status(201).json(data);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: 'Erro ao cadastrar ponto turÃ­stico.' });
  }
});

app.put('/api/pontos/:id', exigirSessaoAdmin, async (req, res) => {
  try {
    if (!serviceSupabase) {
      return res.status(503).json({ message: 'Operações administrativas indisponíveis no servidor.' });
    }

    const { nome, foto, descricao, localizacao } = req.body;
    const { data, error } = await serviceSupabase
      .from('pontos_turisticos')
      .update({ nome, foto: foto || null, descricao, endereco: localizacao })
      .eq('idpontos_turisticos', req.params.id)
      .select()
      .single();

    if (error) throw error;
    return res.json(data);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: 'Erro ao atualizar ponto turÃ­stico.' });
  }
});

app.delete('/api/pontos/:id', exigirSessaoAdmin, async (req, res) => {
  try {
    if (!serviceSupabase) {
      return res.status(503).json({ message: 'Operações administrativas indisponíveis no servidor.' });
    }

    const { error } = await serviceSupabase
      .from('pontos_turisticos')
      .delete()
      .eq('idpontos_turisticos', req.params.id);

    if (error) throw error;
    return res.status(204).send();
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: 'Erro ao remover ponto turÃ­stico.' });
  }
});

app.get('/api/pontos/:id/avaliacoes', async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('avaliacoes')
      .select('nota')
      .eq('ponto_id', req.params.id);

    if (error) throw error;
    return res.json(data);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: 'Erro ao buscar avaliaÃ§Ãµes.' });
  }
});

app.post('/api/pontos/:id/avaliacoes', async (req, res) => {
  try {
    const { usuarioId, nota } = req.body;
    if (!usuarioId || !Number.isInteger(nota) || nota < 1 || nota > 5) {
      return res.status(400).json({ message: 'UsuÃ¡rio e nota entre 1 e 5 sÃ£o obrigatÃ³rios.' });
    }

    const { data, error } = await supabase
      .from('avaliacoes')
      .insert({ usuario_id: usuarioId, ponto_id: req.params.id, nota })
      .select()
      .single();

    if (error) throw error;
    return res.status(201).json(data);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: 'Erro ao registrar avaliaÃ§Ã£o.' });
  }
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Servidor rodando em http://localhost:${PORT}`);
  });
}

module.exports = app;

