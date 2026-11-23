// Confirmation page and one-click unsubscribe endpoint for newsletter email.
const crypto = require('node:crypto');
const { configured, rest } = require('./_supabase.js');

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function verifyToken(token) {
  const secret = process.env.NEWSLETTER_UNSUBSCRIBE_SECRET || '';
  if (secret.length < 32 || typeof token !== 'string') return null;
  const match = token.match(/^([0-9a-f-]{36})\.(\d{10})\.([0-9a-f]{64})$/i);
  if (!match || Number(match[2]) < Math.floor(Date.now() / 1000)) return null;
  const expected = crypto.createHmac('sha256', secret).update(`${match[1]}.${match[2]}`).digest();
  const actual = Buffer.from(match[3], 'hex');
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;
  return match[1];
}

async function readToken(req) {
  if (req.query && req.query.token) return String(req.query.token);
  if (req.body && typeof req.body === 'object') return String(req.body.token || '');
  let raw = req.body;
  if (Buffer.isBuffer(raw)) raw = raw.toString('utf8');
  if (typeof raw !== 'string') raw = await new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => { data += chunk; });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
  if (String(req.headers['content-type'] || '').includes('application/json')) {
    try { return String(JSON.parse(raw || '{}').token || ''); } catch { return ''; }
  }
  return String(new URLSearchParams(raw || '').get('token') || '');
}

function page(res, title, message, token) {
  const action = token
    ? `<form method="post" action="/api/newsletter-unsubscribe"><input type="hidden" name="token" value="${escapeHtml(token)}"><button type="submit">Unsubscribe</button></form>`
    : '';
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).send(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)} — HomeAFar</title><body style="font:16px/1.6 Arial,sans-serif;max-width:600px;margin:12vh auto;padding:24px;color:#2a1c15"><h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p>${action}</body></html>`);
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!['GET', 'POST'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).send('Method not allowed');
  }
  const token = await readToken(req);
  const subscriberId = verifyToken(token);
  if (!subscriberId || !configured('service')) return res.status(400).send('This unsubscribe link is invalid or expired. Please contact homeafar26@gmail.com.');
  if (req.method === 'GET') {
    return page(res, 'Unsubscribe from HomeAFar updates', 'If you no longer want our newsletter, confirm below. Opening this page alone will not change your subscription.', token);
  }
  try {
    await rest('service', `newsletter_subscribers?id=eq.${encodeURIComponent(subscriberId)}&status=eq.subscribed`, {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: { status: 'unsubscribed', unsubscribed_at: new Date().toISOString() },
    });
    return page(res, 'You are unsubscribed', 'You will no longer receive HomeAFar newsletter emails.', '');
  } catch (error) {
    console.error('Newsletter unsubscribe failed', error && error.message);
    return res.status(503).send('We could not update your subscription right now. Please contact homeafar26@gmail.com.');
  }
};
