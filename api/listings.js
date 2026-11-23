// Public events and opportunities, in the exact shape the site already reads from
// /api/listings: { events: [...], opportunities: [...] }.
// Published rows come from Supabase (the anon key + Row Level Security only expose
// published rows). If Supabase is not configured or unreachable, the file
// listings.json is served instead, so the public site never breaks.
const { configured, rest } = require('./_supabase.js');

const fallback = () => {
  try { return require('../listings.json'); } catch { return { events: [], opportunities: [] }; }
};

module.exports = async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return res.status(405).json({ ok: false });
  }
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=30, stale-while-revalidate=300');
  if (!configured('anon')) return res.status(200).json(fallback());
  try {
    const [events, opportunities] = await Promise.all([
      rest('anon', 'events?is_published=eq.true&order=starts_on.asc&limit=200&select=id,title,description,location,starts_on,ends_on,image_url,registration_open'),
      rest('anon', 'opportunities?is_published=eq.true&order=created_at.desc&limit=200&select=id,title,category,description,source_url,image_url,expires_on'),
    ]);
    return res.status(200).json({ events: events || [], opportunities: opportunities || [] });
  } catch (e) {
    console.error('Listings fetch failed', e && e.message);
    return res.status(200).json(fallback());
  }
};
