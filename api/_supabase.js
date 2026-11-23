// Small server-side helper for talking to Supabase over its REST API (no SDK, no
// dependencies). The leading underscore keeps Vercel from exposing this file as an endpoint.
//
// SUPABASE_URL                project URL, e.g. https://xxxx.supabase.co
// SUPABASE_ANON_KEY           public anon key (safe in the browser; RLS protects data)
// SUPABASE_SERVICE_ROLE_KEY   server-only secret. Used ONLY here, to save form submissions.
//                             Never put it in any file that is served to browsers.

function env() {
  const url = String(process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  return {
    url,
    anon: process.env.SUPABASE_ANON_KEY || '',
    service: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
  };
}

const validUrl = (u) => /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?$/i.test(u) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(u);

function configured(kind) {
  const e = env();
  if (!validUrl(e.url)) return false;
  return kind === 'service' ? !!e.service : !!e.anon;
}

// kind: 'service' (bypasses RLS, server only) or 'anon' (subject to RLS).
async function rest(kind, path, { method = 'GET', body, prefer, timeout = 8000 } = {}) {
  const e = env();
  const key = kind === 'service' ? e.service : e.anon;
  const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
  if (prefer) headers.Prefer = prefer;
  const r = await fetch(`${e.url}/rest/v1/${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  });
  if (!r.ok) {
    const text = await r.text().catch(() => '');
    const err = new Error(`Supabase ${method} ${path.split('?')[0]} -> ${r.status} ${text.slice(0, 200)}`);
    err.status = r.status;
    throw err;
  }
  const text = await r.text();
  return text ? JSON.parse(text) : null;
}

module.exports = { env, configured, rest };
