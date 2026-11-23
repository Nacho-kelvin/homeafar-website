// Receives the site's forms (contact, volunteer, partner, membership,
// newsletter, event_registration), saves each submission to Supabase (when
// configured) and emails it through Resend (when configured). Membership
// applications count as received only after they are saved for the admin dashboard.
// Other forms count as received if EITHER the database save or email succeeds.
//
// Environment variables (Vercel > Project > Settings > Environment Variables):
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY   save submissions for the admin dashboard
//                    (server-only; the service-role key never reaches the browser)
//   RESEND_API_KEY   optional if Supabase is set, otherwise required: https://resend.com
//   FORM_TO_EMAIL    optional  where messages go (default: homeafar26@gmail.com)
//   FORM_FROM_EMAIL  optional  sender, must be on a domain verified in Resend
//                              (default: "HomeAFar <onboarding@resend.dev>", which
//                              Resend only delivers to the account owner's own email)

const { configured, rest } = require('./_supabase.js');

const FORMS = ['contact', 'volunteer', 'partner', 'membership', 'newsletter', 'event_registration'];
const FIELDS = ['name', 'email', 'category', 'event', 'message'];
const clean = (v, max) => String(v == null ? '' : v).replace(/\r/g, '').trim().slice(0, max);

async function readBody(req) {
  let b = req.body;
  if (b && typeof b === 'object' && !Buffer.isBuffer(b)) return b;
  if (Buffer.isBuffer(b)) b = b.toString('utf8');
  if (typeof b !== 'string') {
    b = await new Promise((resolve, reject) => {
      let d = '';
      req.on('data', (c) => (d += c));
      req.on('end', () => resolve(d));
      req.on('error', reject);
    });
  }
  return Object.fromEntries(new URLSearchParams(b));
}


const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Saves one submission. Table and column names are fixed here, never taken from the request.
async function saveSubmission(form, data, consent) {
  const base = { name: data.name || null, email: data.email.toLowerCase(), consent };
  if (form === 'contact') {
    return rest('service', 'contact_messages', { method: 'POST', prefer: 'return=minimal',
      body: { ...base, name: data.name || 'Anonymous', category: data.category || null, message: data.message || '(no message)' } });
  }
  if (form === 'membership' || form === 'volunteer' || form === 'partner') {
    const table = { membership: 'membership_applications', volunteer: 'volunteer_applications', partner: 'partnership_enquiries' }[form];
    return rest('service', table, { method: 'POST', prefer: 'return=minimal',
      body: { ...base, name: data.name || 'Anonymous', category: data.category || null, message: data.message || null } });
  }
  if (form === 'newsletter') {
    // Re-subscribing an address that had unsubscribed turns it back on (fresh consent).
    return rest('service', 'newsletter_subscribers?on_conflict=email', { method: 'POST',
      prefer: 'resolution=merge-duplicates,return=minimal',
      body: { email: base.email, name: data.name || null, consent, status: 'subscribed', subscribed_at: new Date().toISOString(), unsubscribed_at: null } });
  }
  // event_registration: match the event by id or by exact title when possible.
  let eventId = null;
  if (data.event) {
    const q = UUID_RE.test(data.event) ? `id=eq.${data.event}` : `title=eq.${encodeURIComponent(data.event)}`;
    try {
      const rows = await rest('service', `events?${q}&select=id&limit=1`);
      if (rows && rows[0]) eventId = rows[0].id;
    } catch {}
  }
  return rest('service', 'event_registrations', { method: 'POST', prefer: 'return=minimal',
    body: { ...base, name: data.name || 'Anonymous', event_id: eventId, event_title: data.event || null, message: data.message || null } });
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false });
  }
  // Same-origin only: a browser posting from another site is rejected. Requests with no
  // Origin header (curl, server-to-server) are not browser cross-site posts and pass.
  const origin = req.headers && req.headers.origin;
  if (origin) {
    let ok = false;
    try { ok = new URL(origin).host === req.headers.host; } catch {}
    if (!ok) return res.status(403).json({ ok: false });
  }
  let body;
  try {
    body = await readBody(req);
  } catch {
    return res.status(400).json({ ok: false });
  }

  // Honeypot: real visitors leave "website" empty. Pretend success to bots.
  if (clean(body.website, 200)) return res.status(200).json({ ok: true });

  const form = clean(body['form-name'] || body.form_kind, 40);
  if (!FORMS.includes(form)) return res.status(400).json({ ok: false });

  const email = clean(body.email, 200);
  if (!EMAIL_RE.test(email)) return res.status(400).json({ ok: false });

  const key = process.env.RESEND_API_KEY;
  const db = configured('service');
  if (!key && !db) {
    console.error('Neither RESEND_API_KEY nor Supabase is configured; form submission could not be delivered.');
    return res.status(500).json({ ok: false });
  }

  const data = {};
  for (const f of FIELDS) if (body[f] != null) data[f] = clean(body[f], f === 'message' ? 5000 : 200);
  const lines = Object.entries(data).map(([k, v]) => `${k}: ${v}`);
  lines.push(`consent: ${body.consent ? 'yes' : 'no'}`);

  let saved = false;
  let sent = false;

  if (db) {
    try {
      await saveSubmission(form, { ...data, email }, !!body.consent);
      saved = true;
    } catch (e) {
      console.error('Saving submission failed', e && e.message);
    }
  }

  if (key) {
    try {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        // Fail fast (-> 502 below) instead of leaving the visitor waiting on a hung provider.
        signal: AbortSignal.timeout(8000),
        body: JSON.stringify({
          from: process.env.FORM_FROM_EMAIL || 'HomeAFar <onboarding@resend.dev>',
          to: [process.env.FORM_TO_EMAIL || 'homeafar26@gmail.com'],
          reply_to: email,
          subject: `[HomeAFar] ${form.replace('_', ' ')} form`.replace(/[\r\n]/g, ' '),
          text: lines.join('\n'),
        }),
      });
      if (r.ok) sent = true;
      else console.error('Resend error', r.status, await r.text().catch(() => ''));
    } catch (e) {
      console.error('Form delivery failed', e && e.message);
    }
  }

  // Never report a membership application as accepted unless it is in the table
  // consumed by /admin/membership. Previously a successful Resend email could mask
  // a failed Supabase insert, leaving the applicant with a false success message.
  if (form === 'membership' && !saved) {
    return res.status(502).json({ ok: false, error: 'membership_not_saved' });
  }

  if (saved || sent) return res.status(200).json({ ok: true });
  return res.status(502).json({ ok: false });
};
