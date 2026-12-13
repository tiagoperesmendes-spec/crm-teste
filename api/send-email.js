// Vercel Serverless Function: POST /api/send-email
// Sends an email via Resend REST API with Supabase JWT authentication
// and safe rich-text HTML formatting support.

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://phdwhcoyzrmucklysqzv.supabase.co';
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const BLOCKED_EXTENSIONS = /\.(exe|bat|cmd|sh|ps1|msi|vbs|vbe|js|jse|com|scr|pif|php|dll|jar)$/i;
const MAX_ATTACHMENTS = 5;
const MAX_TOTAL_ATTACHMENT_BYTES = 3 * 1024 * 1024; // 3 MB raw (~4 MB base64, safe under Vercel 4.5 MB limit)

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Strict allowlist sanitizer for rich-text editor HTML (bold, italic, underline, font, size, color, align, lists)
function sanitizeRichHtml(rawHtml) {
  let html = String(rawHtml || '');
  // Remove dangerous blocks completely
  html = html.replace(/<(script|style|iframe|object|embed|form|meta|link|base)[^>]*>[\s\S]*?<\/\1>/gi, '');
  html = html.replace(/<(script|style|iframe|object|embed|form|meta|link|base)[^>]*\/?>/gi, '');
  // Remove HTML comments
  html = html.replace(/<!--[\s\S]*?-->/g, '');

  const ALLOWED_TAGS = new Set([
    'p', 'br', 'div', 'span', 'b', 'strong', 'i', 'em', 'u',
    'font', 'ul', 'ol', 'li', 'blockquote'
  ]);
  const ALLOWED_STYLE_PROPS = new Set([
    'color', 'background-color', 'font-size', 'font-family',
    'text-align', 'font-weight', 'font-style', 'text-decoration'
  ]);

  return html.replace(/<\/?([a-zA-Z0-9]+)([^>]*)>/g, (match, tagName, attrs) => {
    const tag = tagName.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) return '';
    if (match.startsWith('</')) return `</${tag}>`;
    if (tag === 'br') return '<br>';

    const safeAttrs = [];
    // Extract style attribute safely
    const styleMatch = attrs.match(/\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    if (styleMatch) {
      const rawStyle = styleMatch[1] ?? styleMatch[2] ?? '';
      const cleanRules = rawStyle
        .split(';')
        .map((rule) => rule.trim())
        .filter(Boolean)
        .map((rule) => {
          const colonIdx = rule.indexOf(':');
          if (colonIdx === -1) return '';
          const prop = rule.slice(0, colonIdx).trim().toLowerCase();
          const val = rule.slice(colonIdx + 1).trim();
          if (!ALLOWED_STYLE_PROPS.has(prop)) return '';
          if (/expression|url\s*\(|javascript:|@import|behavior/i.test(val)) return '';
          return `${prop}:${val}`;
        })
        .filter(Boolean);
      if (cleanRules.length > 0) {
        safeAttrs.push(`style="${escapeHtml(cleanRules.join(';'))}"`);
      }
    }

    // Allow safe <font color="..." face="..." size="..."> attributes from execCommand
    if (tag === 'font') {
      const colorM = attrs.match(/\bcolor\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
      if (colorM) {
        const c = (colorM[1] ?? colorM[2] ?? '').trim();
        if (/^(#[0-9a-fA-F]{3,8}|rgb\([0-9,\s]+\)|[a-zA-Z]+)$/.test(c)) {
          safeAttrs.push(`color="${escapeHtml(c)}"`);
        }
      }
      const faceM = attrs.match(/\bface\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
      if (faceM) {
        const f = (faceM[1] ?? faceM[2] ?? '').trim();
        if (/^[a-zA-Z0-9,\s\-']+$/.test(f)) {
          safeAttrs.push(`face="${escapeHtml(f)}"`);
        }
      }
      const sizeM = attrs.match(/\bsize\s*=\s*(?:"([1-7])"|'([1-7])')/i);
      if (sizeM) {
        safeAttrs.push(`size="${sizeM[1] ?? sizeM[2]}"`);
      }
    }

    // Allow align attribute on block tags
    if (tag === 'div' || tag === 'p') {
      const alignM = attrs.match(/\balign\s*=\s*(?:"(left|center|right|justify)"|'(left|center|right|justify)')/i);
      if (alignM) {
        safeAttrs.push(`align="${(alignM[1] ?? alignM[2]).toLowerCase()}"`);
      }
    }

    return safeAttrs.length > 0 ? `<${tag} ${safeAttrs.join(' ')}>` : `<${tag}>`;
  });
}

function buildHtmlBody(message, htmlMessage, senderName) {
  let bodyContent = '';
  if (htmlMessage && String(htmlMessage).trim()) {
    bodyContent = sanitizeRichHtml(htmlMessage);
  } else {
    bodyContent = escapeHtml(message)
      .split(/\r?\n\r?\n/)
      .map((p) => `<p style="margin:0 0 14px 0;line-height:1.6;color:#1F2A2B;">${p.replace(/\r?\n/g, '<br>')}</p>`)
      .join('');
  }

  const safeSender = escapeHtml(senderName || 'Equipa MODO');
  return `<!DOCTYPE html>
<html lang="pt">
<head><meta charset="utf-8"></head>
<body style="margin:0;padding:24px;background:#F6F3EE;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,sans-serif;">
  <div style="max-width:600px;margin:0 auto;background:#FFFFFF;border:1px solid #E4DDD3;border-radius:16px;padding:28px 32px;">
    <div style="font-size:15px;line-height:1.6;color:#1F2A2B;">${bodyContent}</div>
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
  const htmlMessage = typeof body.htmlMessage === 'string' ? body.htmlMessage.slice(0, 40000) : '';
  const senderName = String(body.senderName || authUser?.user_metadata?.full_name || authUser?.email || 'MODO').trim();
  const rawAttachments = Array.isArray(body.attachments) ? body.attachments : [];

  if (!to || !EMAIL_REGEX.test(to)) {
    return res.status(400).json({ error: 'Indica um endereço de email de destino válido.' });
  }
  if (!subject || subject.length > 200) {
    return res.status(400).json({ error: 'O assunto é obrigatório (máximo 200 caracteres).' });
  }
  if (!message || message.length > 10000) {
    return res.status(400).json({ error: 'A mensagem é obrigatória (máximo 10 000 caracteres).' });
  }
  if (rawAttachments.length > MAX_ATTACHMENTS) {
    return res.status(400).json({ error: `Podes anexar no máximo ${MAX_ATTACHMENTS} ficheiros por email.` });
  }

  const validAttachments = [];
  let totalAttachmentBytes = 0;
  for (const att of rawAttachments) {
    const cleanName = String(att?.filename || '')
      .replace(/^.*[\\/]/, '')
      .replace(/[^\w.\-\s()àáâãéêíóôõúçÀÁÂÃÉÊÍÓÔÕÚÇ]/g, '_')
      .trim()
      .slice(0, 140);
    const b64 = String(att?.content || '').replace(/\s+/g, '');
    if (!cleanName || !b64) {
      return res.status(400).json({ error: 'Um dos anexos é inválido.' });
    }
    if (BLOCKED_EXTENSIONS.test(cleanName)) {
      return res.status(400).json({ error: `Tipo de ficheiro não permitido por segurança: ${cleanName}` });
    }
    if (!/^[A-Za-z0-9+/=]+$/.test(b64)) {
      return res.status(400).json({ error: `Conteúdo inválido no anexo: ${cleanName}` });
    }
    const approxBytes = Math.floor((b64.length * 3) / 4);
    totalAttachmentBytes += approxBytes;
    if (totalAttachmentBytes > MAX_TOTAL_ATTACHMENT_BYTES) {
      return res.status(400).json({ error: 'O tamanho total dos anexos excede o limite de 3 MB.' });
    }
    validAttachments.push({ filename: cleanName, content: b64 });
  }

  // 4. Enviar via API REST do Resend
  const fromEmail = (process.env.RESEND_FROM_EMAIL || 'MODO Comunicação <onboarding@resend.dev>').trim();
  const payload = {
    from: fromEmail,
    to: [to],
    subject,
    text: message,
    html: buildHtmlBody(message, htmlMessage, senderName)
  };
  if (validAttachments.length > 0) {
    payload.attachments = validAttachments;
  }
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
