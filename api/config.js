// Gives the admin app the PUBLIC Supabase settings (project URL + anon key).
// The anon key is designed to be public; Row Level Security is what protects the data.
// The service-role key is never read or returned here.
const { env, configured } = require('./_supabase.js');

module.exports = function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ ok: false });
  }
  res.setHeader('Cache-Control', 'no-store');
  if (!configured('anon')) return res.status(503).json({ ok: false, error: 'not_configured' });
  const e = env();
  return res.status(200).json({ ok: true, url: e.url, anonKey: e.anon });
};
