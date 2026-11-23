// Sends a newsletter campaign to the consented, currently subscribed audience.
// This endpoint is admin-only. Secrets stay in Vercel environment variables.
const crypto = require('node:crypto');
const { env, configured, rest } = require('./_supabase.js');

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_RECIPIENTS = 500;

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function bodyOf(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body;
  let raw = req.body;
  if (Buffer.isBuffer(raw)) raw = raw.toString('utf8');
  if (typeof raw !== 'string') raw = await new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => { data += chunk; });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
  try { return JSON.parse(raw || '{}'); } catch { return {}; }
}

function unsubscribeToken(id, expires, secret) {
  const payload = `${id}.${expires}`;
  const signature = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  return `${payload}.${signature}`;
}

async function adminFromRequest(req) {
  const authorization = String(req.headers.authorization || '');
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  if (!match || !configured('anon') || !configured('service')) return null;
  const cfg = env();
  const authResponse = await fetch(`${cfg.url}/auth/v1/user`, {
    headers: { apikey: cfg.anon, Authorization: `Bearer ${match[1]}` },
    signal: AbortSignal.timeout(8000),
  });
  if (!authResponse.ok) return null;
  const user = await authResponse.json();
  if (!user || !UUID_RE.test(user.id || '')) return null;
  const profiles = await rest('service', `profiles?id=eq.${encodeURIComponent(user.id)}&select=role,is_active&limit=1`);
  const profile = profiles && profiles[0];
  return profile && profile.is_active && ['admin', 'super_admin'].includes(profile.role) ? user : null;
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false });
  }
  const origin = req.headers.origin;
  if (origin) {
    let sameOrigin = false;
    try { sameOrigin = new URL(origin).host === req.headers.host; } catch {}
    if (!sameOrigin) return res.status(403).json({ ok: false, error: 'origin_not_allowed' });
  }
  let user;
  try { user = await adminFromRequest(req); } catch (error) {
    console.error('Newsletter admin verification failed', error && error.message);
    return res.status(503).json({ ok: false, error: 'auth_unavailable' });
  }
  if (!user) return res.status(403).json({ ok: false, error: 'admin_required' });

  const key = process.env.RESEND_API_KEY;
  // Match the form endpoint's safe Resend fallback. A verified custom sender is
  // recommended for production, but its absence should not disable campaigns
  // once RESEND_API_KEY is configured.
  const from = process.env.NEWSLETTER_FROM_EMAIL || process.env.FORM_FROM_EMAIL || 'HomeAFar <onboarding@resend.dev>';
  const secret = process.env.NEWSLETTER_UNSUBSCRIBE_SECRET;
  let siteUrl = String(process.env.SITE_URL || '').replace(/\/+$/, '');
  if (!siteUrl && process.env.VERCEL_URL) siteUrl = `https://${process.env.VERCEL_URL}`;
  if (!key || !secret || secret.length < 32 || !/^https:\/\//i.test(siteUrl) || !configured('service')) {
    return res.status(503).json({ ok: false, error: 'newsletter_not_configured' });
  }

  const body = await bodyOf(req);
  const subject = String(body.subject || '').trim();
  const message = String(body.message || '').trim();
  const campaignId = String(body.campaignId || '');
  if (!subject || subject.length > 180 || !message || message.length > 8000 || !UUID_RE.test(campaignId)) {
    return res.status(400).json({ ok: false, error: 'invalid_campaign' });
  }

  let recipients = [];
  try {
    for (let offset = 0; offset <= MAX_RECIPIENTS; offset += 1000) {
      const rows = await rest('service', `newsletter_subscribers?select=id,email,name&status=eq.subscribed&consent=eq.true&order=id.asc&limit=1000&offset=${offset}`);
      recipients.push(...(rows || []));
      if (!rows || rows.length < 1000) break;
    }
  } catch (error) {
    console.error('Newsletter recipient lookup failed', error && error.message);
    return res.status(503).json({ ok: false, error: 'audience_unavailable' });
  }
  recipients = recipients.filter((r) => r && UUID_RE.test(r.id || '') && EMAIL_RE.test(r.email || ''));
  if (!recipients.length) return res.status(409).json({ ok: false, error: 'audience_empty' });
  if (recipients.length > MAX_RECIPIENTS) return res.status(413).json({ ok: false, error: 'audience_too_large', maxRecipients: MAX_RECIPIENTS });

  const safeSubject = subject.replace(/[\r\n]/g, ' ');
  const escapedMessage = escapeHtml(message).replace(/\n/g, '<br>');
  const chunks = [];
  for (let i = 0; i < recipients.length; i += 100) chunks.push(recipients.slice(i, i + 100));
  let accepted = 0;
  const failures = [];
  for (let batchIndex = 0; batchIndex < chunks.length; batchIndex++) {
    const emails = chunks[batchIndex].map((recipient) => {
      const token = unsubscribeToken(recipient.id, Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 365, secret);
      const unsubscribeUrl = `${siteUrl}/api/newsletter-unsubscribe?token=${encodeURIComponent(token)}`;
      const text = `${message}\n\nYou are receiving this because you subscribed to HomeAFar updates. Unsubscribe: ${unsubscribeUrl}`;
      const html = `<main style="font-family:Arial,sans-serif;line-height:1.6;max-width:640px;margin:0 auto;padding:24px;color:#2a1c15"><h1 style="font-size:24px">${escapeHtml(safeSubject)}</h1><p>${escapedMessage}</p><hr><p style="font-size:13px;color:#66584e">You are receiving this because you subscribed to HomeAFar updates. <a href="${escapeHtml(unsubscribeUrl)}">Unsubscribe</a>.</p></main>`;
      return {
        from,
        to: [recipient.email],
        subject: safeSubject,
        text,
        html,
        headers: {
          'List-Unsubscribe': `<${unsubscribeUrl}>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        },
      };
    });
    try {
      const response = await fetch('https://api.resend.com/emails/batch', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': `homeafar-newsletter-${campaignId}-${batchIndex}`,
        },
        body: JSON.stringify(emails),
        signal: AbortSignal.timeout(8000),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        failures.push({ batch: batchIndex + 1, status: response.status });
        console.error('Resend newsletter batch failed', response.status, JSON.stringify(result).slice(0, 300));
      } else {
        accepted += Array.isArray(result.data) ? result.data.length : emails.length;
      }
    } catch (error) {
      failures.push({ batch: batchIndex + 1, status: 'network_error' });
      console.error('Resend newsletter request failed', error && error.message);
    }
  }

  return res.status(failures.length ? 502 : 200).json({
    ok: failures.length === 0,
    accepted,
    total: recipients.length,
    failedBatches: failures,
    campaignId,
  });
};
