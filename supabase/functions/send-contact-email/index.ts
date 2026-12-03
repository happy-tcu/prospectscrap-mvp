import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const resendApiKey = Deno.env.get('RESEND_API_KEY');
const resendFrom = Deno.env.get('RESEND_FROM') || 'onboarding@resend.dev';
const supabaseUrl = Deno.env.get('SUPABASE_URL');
const supabaseServiceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

const BASE_CORS_HEADERS = {
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin',
};

const STATIC_ALLOWED_ORIGINS = new Set<string>([
  'http://localhost:8080',
  'http://localhost:5173',
]);

const TRYCLOUDFLARE_REGEX = /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/i;
const VERCEL_REGEX = /^https:\/\/[a-z0-9-]+\.vercel\.app$/i;

function envAllowedOrigins(): Set<string> {
  const raw = Deno.env.get('ALLOWED_ORIGIN') || '';
  return new Set(raw.split(',').map((s) => s.trim()).filter(Boolean));
}

function resolveCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin') || req.headers.get('origin') || '';
  const envOrigins = envAllowedOrigins();
  const allowed =
    (origin && STATIC_ALLOWED_ORIGINS.has(origin)) ||
    (origin && envOrigins.has(origin)) ||
    (origin && TRYCLOUDFLARE_REGEX.test(origin)) ||
    (origin && VERCEL_REGEX.test(origin));
  if (allowed) return { ...BASE_CORS_HEADERS, 'Access-Control-Allow-Origin': origin };
  return { ...BASE_CORS_HEADERS };
}

function json(body: unknown, status: number, cors: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  });
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function bodyToHtml(body: string, senderName: string): string {
  const escaped = escapeHtml(body).replace(/\r\n/g, '\n');
  const paragraphs = escaped.split(/\n{2,}/).map((p) =>
    `<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#1b2447;">${p.replace(/\n/g, '<br/>')}</p>`
  ).join('');
  const displayName = escapeHtml(senderName || 'ProspectScrap');
  return `<!doctype html><html><body style="margin:0;padding:0;background:#f4f6fb;font-family:'Helvetica Neue',Arial,sans-serif;color:#1b2447;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6fb;padding:32px 16px;">
<tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 4px 20px rgba(11,20,48,0.06);">
<tr><td style="background:linear-gradient(135deg,#0B1430 0%,#1b2447 55%,#4880FF 100%);padding:28px 32px;">
<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="width:40px;height:40px;background:#4880FF;border-radius:10px;text-align:center;vertical-align:middle;color:#ffffff;font-size:22px;font-weight:800;line-height:40px;">P</td>
<td style="padding-left:12px;color:#ffffff;font-size:18px;font-weight:700;letter-spacing:0.2px;">ProspectScrap</td>
</tr></table>
</td></tr>
<tr><td style="padding:32px;">
<p style="margin:0 0 20px;font-size:13px;color:#8892a6;">From ${displayName}</p>
${paragraphs}
</td></tr>
<tr><td style="padding:20px 32px;background:#f9fafc;border-top:1px solid #eef1f7;font-size:12px;color:#8892a6;text-align:center;">
Sent via ProspectScrap &mdash; bakame.online
</td></tr>
</table>
</td></tr></table>
</body></html>`;
}

async function checkRateLimit(jwt: string, userId: string): Promise<{ allowed: boolean }> {
  if (!supabaseUrl || !supabaseServiceRoleKey) return { allowed: true };
  try {
    const supabase = createClient(supabaseUrl, supabaseServiceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const now = new Date();
    const windowStart = new Date(Math.floor(now.getTime() / 60000) * 60000).toISOString();
    const { data: existing, error: selErr } = await supabase
      .from('rate_limits')
      .select('count')
      .eq('user_id', `email:${userId}`)
      .eq('window_start', windowStart)
      .maybeSingle();
    if (selErr && (selErr as any).code !== '42P01') return { allowed: true };
    const next = (existing?.count ?? 0) + 1;
    if (next > 20) return { allowed: false };
    await supabase.from('rate_limits').upsert(
      { user_id: `email:${userId}`, window_start: windowStart, count: next },
      { onConflict: 'user_id,window_start' },
    );
    return { allowed: true };
  } catch {
    return { allowed: true };
  }
}

serve(async (req) => {
  const cors = resolveCorsHeaders(req);
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, cors);

  try {
    if (!resendApiKey) return json({ error: 'resend_not_configured' }, 500, cors);
    if (!supabaseUrl || !supabaseServiceRoleKey) return json({ error: 'supabase_env_missing' }, 500, cors);

    const authHeader = req.headers.get('Authorization') || req.headers.get('authorization') || '';
    const jwt = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!jwt) return json({ error: 'missing_authorization' }, 401, cors);

    const supabase = createClient(supabaseUrl, supabaseServiceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: userErr } = await supabase.auth.getUser(jwt);
    if (userErr || !userData?.user) return json({ error: 'invalid_token' }, 401, cors);
    const user = userData.user;
    const senderEmail = user.email || '';
    const senderName = (user.user_metadata as any)?.full_name || (user.user_metadata as any)?.name || '';

    const rl = await checkRateLimit(jwt, user.id);
    if (!rl.allowed) return json({ error: 'rate_limited', message: 'Too many emails sent in the last minute. Wait and retry.' }, 429, cors);

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') return json({ error: 'invalid_body' }, 400, cors);

    const to: string = String((body as any).to || '').trim();
    const subject: string = String((body as any).subject || '').trim();
    const message: string = String((body as any).body || '').trim();
    const contactId: string | undefined = (body as any).contact_id;

    if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return json({ error: 'invalid_recipient' }, 400, cors);
    if (!subject) return json({ error: 'missing_subject' }, 400, cors);
    if (!message) return json({ error: 'missing_body' }, 400, cors);
    if (subject.length > 300) return json({ error: 'subject_too_long' }, 400, cors);
    if (message.length > 20000) return json({ error: 'body_too_long' }, 400, cors);

    const fromHeader = senderName
      ? `${senderName} <${resendFrom}>`
      : resendFrom;

    const replyTo = senderEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(senderEmail)
      ? senderEmail
      : undefined;

    const payload: Record<string, unknown> = {
      from: fromHeader,
      to: [to],
      subject,
      html: bodyToHtml(message, senderName || senderEmail || 'ProspectScrap'),
      text: message,
    };
    if (replyTo) payload.reply_to = replyTo;

    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      console.error('Resend error', resp.status, data);
      return json({ error: 'resend_failed', status: resp.status, details: data }, 502, cors);
    }

    // Log send to audit table (best-effort)
    try {
      await supabase.from('email_sends').insert({
        user_id: user.id,
        contact_id: contactId ?? null,
        to_address: to,
        subject,
        resend_id: (data as any)?.id ?? null,
      });
    } catch (e) {
      console.log('email_sends log skipped', (e as any)?.message);
    }

    return json({ ok: true, id: (data as any)?.id }, 200, cors);
  } catch (e: any) {
    console.error('send-contact-email error', e);
    return json({ error: 'internal_error', message: e?.message || 'unknown' }, 500, cors);
  }
});
