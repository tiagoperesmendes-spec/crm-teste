// Vercel Serverless Function: POST /api/send-email
// Sends an email via Resend REST API with Supabase JWT authentication.

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://phdwhcoyzrmucklysqzv.supabase.co';
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildHtmlBody(message, senderName) {
  const safeParagraphs = escapeHtml(message)
    .split(/\r?\n\r?\n/)
    .map((p) => `<p style="margin:0 0 14px 0;line-height:1.6;color:#1F2A2B;">${p.replace(/\r?\n/g, '<br>')}</p>`)
    .join('');

  const safeSender = escapeHtml(senderName || 'Equipa MODO');
  return `<!DOCTYPE html>
<html lang="pt">
<head><meta charset="utf-8"></head>
<body style="margin:0;padding:24px;background:#F6F3EE;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,sans-serif;">
  <div style="max-width:600px;margin:0 auto;background:#FFFFFF;border:1px solid #E4DDD3;border-radius:16px;padding:28px 32px;">
    <div style="font-size:15px;">${safeParagraphs}</div>
    <hr style="border:none;border-top:1px solid #EAE5DF;margin:24px 0 16px 0;">
    <div style="font-size:12px;color:#6B7677;">
      Enviado por <strong style="color:#1F2A2B;">${safeSender}</strong> através da plataforma MODO.
    </div>
  </div>
</body>
</html>`;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Método não permitido.' });
  }

  // 1. Verificar se a chave Resend está configurada no servidor
  const resendApiKey = process.env.RESEND_API_KEY;
  if (!resendApiKey) {
    return res.status(503).json({
      error: 'O envio de emails ainda não está configurado. Adiciona a variável RESEND_API_KEY nas definições do projeto no Vercel.'
    });
  }

  // 2. Verificar autenticação do utilizador (JWT Supabase válido)
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || req.headers['x-supabase-apikey'] || '';

  if (!token || !anonKey) {
    return res.status(401).json({ error: 'Sessão inválida ou expirada. Inicia sessão novamente para enviar emails.' });
  }

  let authUser = null;
  try {
    const authRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: String(anonKey)
      }
    });
    if (!authRes.ok) {
      return res.status(401).json({ error: 'Sessão expirada. Atualiza a página e tenta novamente.' });
    }
    authUser = await authRes.json();
  } catch (err) {
    return res.status(500).json({ error: 'Não foi possível validar a sessão no servidor.' });
  }

  // 3. Validar dados de entrada
  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const to = String(body.to || '').trim();
  const subject = String(body.subject || '').trim();
  const message = String(body.message || '').trim();
  const senderName = String(body.senderName || authUser?.user_metadata?.full_name || authUser?.email || 'MODO').trim();

  if (!to || !EMAIL_REGEX.test(to)) {
    return res.status(400).json({ error: 'Indica um endereço de email de destino válido.' });
  }
  if (!subject || subject.length > 200) {
    return res.status(400).json({ error: 'O assunto é obrigatório (máximo 200 caracteres).' });
  }
  if (!message || message.length > 10000) {
    return res.status(400).json({ error: 'A mensagem é obrigatória (máximo 10 000 caracteres).' });
  }

  // 4. Enviar via API REST do Resend
  const fromEmail = (process.env.RESEND_FROM_EMAIL || 'MODO Comunicação <onboarding@resend.dev>').trim();
  const payload = {
    from: fromEmail,
    to: [to],
    subject,
    text: message,
    html: buildHtmlBody(message, senderName)
  };
  if (authUser?.email && EMAIL_REGEX.test(authUser.email)) {
    payload.reply_to = authUser.email;
  }

  try {
    const resendRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });

    const data = await resendRes.json().catch(() => ({}));
    if (!resendRes.ok) {
      const rawMsg = data?.message || data?.error || 'Erro ao enviar email pelo Resend.';
      // Ajudar o utilizador com mensagem clara se ainda estiver no modo de teste do Resend
      if (String(rawMsg).toLowerCase().includes('only send testing emails to your own email')) {
        return res.status(403).json({
          error: 'No modo gratuito sem domínio verificado no Resend, só podes enviar emails de teste para o teu próprio email da conta Resend. Para enviar para jornalistas, verifica um domínio no Resend e define RESEND_FROM_EMAIL no Vercel.'
        });
      }
      return res.status(resendRes.status).json({ error: rawMsg });
    }

    return res.status(200).json({
      ok: true,
      id: data.id || null,
      from: fromEmail,
      to
    });
  } catch (err) {
    return res.status(502).json({ error: 'Falha de ligação ao serviço Resend. Tenta novamente.' });
  }
}
