// Serves /sitemap.xml and /robots.txt for whatever domain the site is running on,
// so no address is hard-coded: it works on the Vercel preview URL today and on the
// real domain the moment it is attached. (vercel.json rewrites the two public URLs here.)

const ROUTES = [
  '/', '/about', '/safe-landing', '/tourism-to-africa', '/protection-and-justice', '/womens-health',
  '/events', '/stories-from-afar', '/beyond-the-borders', '/beyond-the-borders/kenya',
  '/opportunities', '/get-involved', '/contact', '/privacy',
];

function origin(req) {
  const h = req.headers || {};
  const host = String(h['x-forwarded-host'] || h.host || '').split(',')[0].trim();
  if (!/^[a-z0-9.-]+(:\d+)?$/i.test(host)) return '';
  const local = /^(localhost|127\.0\.0\.1)(:|$)/i.test(host);
  const proto = local ? 'http' : 'https';
  return `${proto}://${host}`;
}

function handler(req, res) {
  const base = origin(req);
  const url = new URL(req.url || '/', 'http://x');
  const kind = url.searchParams.get('f');
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=3600');
  if (kind === 'sitemap') {
    const body =
      '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
      ROUTES.map((r) => `<url><loc>${base}${r}</loc></url>`).join('\n') +
      '\n</urlset>\n';
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.statusCode = 200;
    return res.end(body);
  }
  if (kind === 'robots') {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.statusCode = 200;
    return res.end(`User-agent: *\nAllow: /\nDisallow: /admin\n${base ? `\nSitemap: ${base}/sitemap.xml\n` : ''}`);
  }
  if (kind === 'indexnow') {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.statusCode = 200;
    return res.end('1546e35541a34403b8dd38cdd84ddf4c');
  }
  res.statusCode = 404;
  res.end('Not found');
}

module.exports = handler;
module.exports.ROUTES = ROUTES;
