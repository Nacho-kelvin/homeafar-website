// Published stories and site-content blocks (homepage, featured, announcements,
// updates) as JSON, for the public site to consume.
//   GET /api/content                -> { stories: [...], blocks: [...] }
//   GET /api/content?type=stories   -> { stories: [...] }
//   GET /api/content?type=blocks&section=announcements
const { configured, rest } = require('./_supabase.js');

const SECTIONS = ['homepage', 'featured', 'announcements', 'updates'];

module.exports = async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return res.status(405).json({ ok: false });
  }
  // Published content must reflect an admin publish/unpublish promptly. A stale
  // CDN response can keep removed stories visible, so do not cache this endpoint.
  res.setHeader('Cache-Control', 'private, no-store, max-age=0, must-revalidate');
  if (!configured('anon')) return res.status(200).json({ stories: [], blocks: [] });
  const url = new URL(req.url || '/', 'http://x');
  const type = url.searchParams.get('type');
  const section = url.searchParams.get('section');
  try {
    const out = {};
    if (!type || type === 'stories') {
      out.stories = (await rest('anon', 'stories?is_published=eq.true&order=published_at.desc.nullslast&limit=100&select=id,title,slug,summary,body,author,image_url,published_at')) || [];
    }
    if (!type || type === 'blocks') {
      const filter = SECTIONS.includes(section) ? `&section=eq.${section}` : '';
      out.blocks = (await rest('anon', `site_content?is_published=eq.true${filter}&order=section.asc,sort_order.asc&limit=200&select=id,section,title,body,link_url,image_url,sort_order`)) || [];
    }
    return res.status(200).json(out);
  } catch (e) {
    console.error('Content fetch failed', e && e.message);
    return res.status(200).json({ stories: [], blocks: [] });
  }
};
