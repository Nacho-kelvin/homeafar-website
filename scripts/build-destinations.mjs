// Builds the destination pages (Kenya today, other countries later) from
// data/destinations/<country>.json into prerendered HTML: /tourism-to-africa/<country>.html
//
//   node scripts/build-destinations.mjs            # every country in data/destinations/
//   node scripts/build-destinations.mjs kenya      # one country
//
// It reuses the site's real header, footer, stylesheet, fonts and canonical domain by reading them
// from tourism-to-africa.html, so those never drift. Photos come from images/destinations/<country>/
// (see scripts/photos.mjs); a photo that does not exist yet is simply left out (the section
// becomes a clean single column), so no page ever shows a broken, blank or misleading image.
//
// No dependencies. Re-run after editing the JSON, the photos, or site-src/destinations/*.

import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'

const root = fileURLToPath(new URL('..', import.meta.url))
const read = (p) => readFileSync(join(root, p), 'utf8')
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const slug = (s) => String(s).toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const fill = (s, name) => String(s).replaceAll('{country}', name)

// ---- site context taken from the live Tourism page --------------------------------------------
const tourism = read('tourism-to-africa.html')
const siteBase = (tourism.match(/<link rel="canonical" href="(https?:\/\/[^/"]+)/) || [])[1]
if (!siteBase) throw new Error('Could not read the canonical domain from tourism-to-africa.html')
const header = tourism.match(/<header class="header">[\s\S]*?<\/header>/)[0]
const footer = tourism.match(/<footer class="footer">[\s\S]*?<\/footer>/)[0]
const fontPreloads = tourism.match(/<link rel="preload" as="font"[^>]*>/g).join('\n')
const mainCss = tourism.match(/<link rel="stylesheet" crossorigin href="(\/assets\/[^"]+\.css)">/)[1]
const orgLd = tourism.match(/<script type="application\/ld\+json">\{"@context":"https:\/\/schema.org","@type":"Organization"[\s\S]*?<\/script>/)[0]
const siteLd = tourism.match(/<script type="application\/ld\+json">\{"@context":"https:\/\/schema.org","@type":"WebSite"[\s\S]*?<\/script>/)[0]
const ogImage = `${siteBase}/images/brand/og-image.jpg`

// ---- hashed assets (the /assets folder is cached for a year, so a changed file needs a new name) ---
function emitAsset(srcName, ext, transform) {
  const src = transform(read(`site-src/destinations/${srcName}.${ext}`))
  const hash = createHash('sha256').update(src).digest('hex').slice(0, 8)
  const name = `${srcName}-${hash}.${ext}`
  for (const f of readdirSync(join(root, 'assets'))) if (f.startsWith(`${srcName}-`) && f.endsWith(`.${ext}`) && f !== name) unlinkSync(join(root, 'assets', f))
  writeFileSync(join(root, 'assets', name), src)
  return `/assets/${name}`
}
const minCss = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s*([{};,>])\s*/g, '$1').replace(/;}/g, '}').replace(/\s+/g, ' ').trim()
const cssHref = emitAsset('destination', 'css', minCss)
const jsHref = emitAsset('destination', 'js', (s) => s)

// ---- icons -----------------------------------------------------------------------------------------
const ICONS = {
  paw: '<circle cx="11" cy="4" r="2"/><circle cx="18" cy="8" r="2"/><circle cx="20" cy="16" r="2"/><path d="M9 10a5 5 0 0 1 5 5v3.5a3.5 3.5 0 0 1-6.84 1.045Q6.52 17.48 4.46 16.84A3.5 3.5 0 0 1 5.5 10Z"/>',
  waves: '<path d="M2 6c.6.5 1.2 1 2.5 1C7 7 7 5 9.5 5c2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1"/><path d="M2 12c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1"/><path d="M2 18c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1"/>',
  mountain: '<path d="m8 3 4 8 5-5 5 15H2L8 3z"/>',
  landmark: '<line x1="3" x2="21" y1="22" y2="22"/><line x1="6" x2="6" y1="18" y2="11"/><line x1="10" x2="10" y1="18" y2="11"/><line x1="14" x2="14" y1="18" y2="11"/><line x1="18" x2="18" y1="18" y2="11"/><polygon points="12 2 20 7 4 7"/>',
  utensils: '<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/>',
  leaf: '<path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"/><path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"/>',
  building: '<rect width="16" height="20" x="4" y="2" rx="2"/><path d="M9 22v-4h6v4"/><path d="M8 6h.01M12 6h.01M16 6h.01M8 10h.01M12 10h.01M16 10h.01M8 14h.01M12 14h.01M16 14h.01"/>',
  coffee: '<path d="M10 2v2"/><path d="M14 2v2"/><path d="M6 2v2"/><path d="M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1z"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>',
  house: '<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  alert: '<circle cx="12" cy="12" r="10"/><path d="M12 8v4"/><path d="M12 16h.01"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
}
const icon = (name, size = 22, extra = '') =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"${extra}>${ICONS[name]}</svg>`

// ---- the <head> every generated page shares ---------------------------------------------------------
const headHtml = ({ title, description, url, ld }) => `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<meta name="theme-color" content="#FAF4E8" />
<meta name="robots" content="index, follow, max-image-preview:large" />
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}" />
<meta property="og:site_name" content="HomeAFar" />
<meta property="og:title" content="${esc(title)}" />
<meta property="og:description" content="${esc(description)}" />
<meta property="og:type" content="website" />
<meta property="og:url" content="${url}" />
<meta property="og:locale" content="en_GB" />
<meta property="og:image" content="${ogImage}" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta property="og:image:alt" content="HomeAFar: Home is wherever we find each other" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${esc(title)}" />
<meta name="twitter:description" content="${esc(description)}" />
<meta name="twitter:image" content="${ogImage}" />
<link rel="canonical" href="${url}" />
<link rel="icon" type="image/png" sizes="32x32" href="/images/brand/favicon-32.png" />
<link rel="apple-touch-icon" href="/images/brand/favicon-180.png" />
${ld}
<link rel="stylesheet" crossorigin href="${mainCss}">
<link rel="stylesheet" href="${cssHref}">
${fontPreloads}
<script defer src="${jsHref}"></script>
</head>`

// ---- build one country ---------------------------------------------------------------------------------
function buildCountry(file) {
  const d = JSON.parse(read(`data/destinations/${file}`))
  const shared = JSON.parse(read('data/destinations/_shared.json'))
  const N = d.name
  const manifestPath = `images/destinations/${d.slug}/manifest.json`
  const manifest = existsSync(join(root, manifestPath)) ? JSON.parse(read(manifestPath)) : {}
  const missing = []

  // Sector of a photo: explicit, or the folder the manifest says it lives in.
  const photo = (img, sector, { sizes, eager = false, cls = '' } = {}) => {
    // img.ref reuses a photo that already lives elsewhere in /images (for example images/selected/stock/<name>),
    // with its widths and size written in the JSON, so one photo is never stored twice.
    const m = img.ref ? { widths: img.widths, width: img.width, height: img.height } : manifest[img.id]
    const sec = img.sector || sector
    if (!m || (!img.ref && m.sector !== sec)) { missing.push(`${sec}/${img.id || img.ref}`); return '' }
    const base = img.ref ? `/images/${img.ref}` : `/images/destinations/${d.slug}/${sec}/${img.id}`
    const srcset = m.widths.map((w) => `${base}-${w}.webp ${w}w`).join(', ')
    const src = `${base}-${m.widths.includes(1200) && !eager ? 1200 : m.widths[m.widths.length - 1]}.webp`
    const pos = img.pos ? ` style="--pos:${esc(img.pos)}"` : ''
    const lead = eager ? '<img class="hero-img"' : cls ? `<img class="${cls}"` : '<img'
    return `${lead} src="${src}" srcset="${srcset}" sizes="${sizes}" width="${m.width}" height="${m.height}" alt="${esc(img.alt)}"${pos}${eager ? ' fetchpriority="high" decoding="async"' : ' loading="lazy" decoding="async"'}/>`
  }
  const figure = (img, sector, sizes, cls = '') => {
    const p = photo(img, sector, { sizes })
    return p ? `<figure class="dfig ${cls}">${p}</figure>` : ''
  }

  // Place-specific photo: drop <place-slug>.jpg into the sector folder and re-run photos.mjs, no JSON edit needed.
  const placeCard = (p, sector) => {
    const id = slug(p.name)
    const m = manifest[id]
    const pic = m && m.sector === sector ? `<div class="dcard-img">${photo({ id, alt: p.alt || `${p.name}` }, sector, { sizes: '(min-width:900px) 280px, 90vw' })}</div>` : ''
    return `<li class="dcard">${pic}<div class="dcard-body"><h4>${esc(p.name)}</h4><p>${esc(p.text)}</p></div></li>`
  }
  const chipList = (chips) => `<ul class="dchips">${chips.map((c) => `<li><strong>${esc(c.name)}</strong><span>${esc(c.text)}</span></li>`).join('')}</ul>`

  const sectorHtml = d.sectors.map((s, i) => {
    const figs = (s.images || []).map((im, k) => figure(im, s.id, '(min-width:900px) 520px, 100vw', k ? 'dfig-2' : 'dfig-1')).filter(Boolean).join('')
    const media = figs ? `<div class="dmedia">${figs}</div>` : ''
    const places = s.places ? `<h3 class="dsub">${esc(s.placesTitle || 'Places to explore')}</h3><ul class="dcards">${s.places.map((p) => placeCard(p, s.id)).join('')}</ul>` : ''
    const chips = s.chips ? `<h3 class="dsub">${esc(s.chipsTitle)}</h3>${chipList(s.chips)}` : ''
    const note = s.note ? `<p class="dnote" role="note">${esc(s.note)}</p>` : ''
    return `<section class="dsec${i % 2 ? ' dsec-alt' : ''}" id="${s.id}" aria-labelledby="${s.id}-h"><div class="wrap dsplit${figs ? '' : ' dsplit-solo'}">${media}<div class="dtext"><span class="eyebrow">${esc(s.eyebrow)}</span><h2 id="${s.id}-h">${esc(s.title)}</h2>${s.intro.map((t) => `<p>${esc(t)}</p>`).join('')}${places}${chips}${note}</div></div></section>`
  })

  // Coffee is its own showcase, placed after the farms-and-community section it belongs to.
  const c = d.coffee
  const coffeeImgs = [c.image, ...c.gallery].map((im) => photo(im, 'coffee', { sizes: '(min-width:900px) 360px, 50vw' })).filter(Boolean)
  const coffeeHtml = `<section class="dcoffee" id="${c.id}" aria-labelledby="${c.id}-h"><div class="wrap"><div class="dcoffee-head"><span class="eyebrow">${esc(c.eyebrow)}</span><h2 id="${c.id}-h">${esc(c.title)}</h2><p class="dcoffee-lead">${esc(c.intro)}</p></div>${coffeeImgs.length ? `<div class="dcoffee-gal dcoffee-gal-${Math.min(coffeeImgs.length, 4)}">${coffeeImgs.map((p) => `<figure class="dfig">${p}</figure>`).join('')}</div>` : ''}<div class="dcoffee-grid">${c.experiences.map((e) => `<article class="dxp"><h3>${esc(e.title)}</h3><ul>${e.points.map((p) => `<li>${esc(p)}</li>`).join('')}</ul></article>`).join('')}</div><h3 class="dsub dsub-light">${esc(c.regionsTitle)}</h3><ul class="dregions">${c.regions.map((r) => `<li>${esc(r)}</li>`).join('')}</ul><p class="dcoffee-close">${esc(c.closing)}</p><p class="dnote dnote-light" role="note">${esc(c.note)}</p><p><a class="btn" href="#enquire" data-interest="${esc(c.cta.interest)}">${esc(c.cta.label)}</a></p></div></section>`

  // order: sectors up to and including agriculture, then coffee, then city
  const at = d.sectors.findIndex((s) => s.id === 'agricultural-tourism')
  const body = [...sectorHtml.slice(0, at + 1), coffeeHtml, ...sectorHtml.slice(at + 1)].join('\n')

  // ---- hero, nav, welcome, tiles ----
  const hero = photo({ ...d.hero.image, alt: d.hero.image.alt }, 'hero', { sizes: '100vw', eager: true })
  const navItems = [...d.sectors.map((s) => [s.id, s.nav]).slice(0, at + 1), [c.id, c.nav], ...d.sectors.map((s) => [s.id, s.nav]).slice(at + 1), [d.gallery.id, d.gallery.nav], [d.language.id, d.language.nav], [d.story.id, d.story.nav], [d.faq.id, d.faq.nav], [d.why.id, d.why.nav]]
  const jump = `<nav class="dnav" aria-label="Sections on this page"><div class="wrap"><ul>${navItems.map(([id, label]) => `<li><a href="#${id}">${esc(label)}</a></li>`).join('')}<li><a class="dnav-cta" href="#enquire">Enquire</a></li></ul></div></nav>`
  const tiles = [...d.sectors.map((s) => ({ id: s.id, title: s.nav, text: s.tile, icon: s.icon })).slice(0, at + 1), { id: c.id, title: c.nav, text: 'From farm to cup in the highlands', icon: 'coffee' }, ...d.sectors.map((s) => ({ id: s.id, title: s.nav, text: s.tile, icon: s.icon })).slice(at + 1), { id: d.language.id, title: d.language.nav, text: 'Kiswahili words to start with', icon: 'globe' }]
  const tilesHtml = `<ul class="dtiles">${tiles.map((t) => `<li><a class="dtile" href="#${t.id}"><span class="dtile-ico">${icon(t.icon, 24)}</span><span class="dtile-t">${esc(t.title)}</span><span class="dtile-s">${esc(t.text)}</span></a></li>`).join('')}</ul>`

  const crumb = `<nav class="crumbs" aria-label="Breadcrumb"><a href="/">${icon('house', 15)}Home</a>${icon('chevron', 14)}<a href="/tourism-to-africa">Tourism to Africa</a>${icon('chevron', 14)}<span aria-current="page">${esc(N)}</span></nav>`
  const heroHtml = `<section class="hero dhero">${hero}<div class="wrap hero-text">${crumb}<h1>${esc(N)}</h1><p class="lead">${esc(d.hero.tagline)}</p><p class="dhero-sub">${esc(d.hero.lead)}</p><div class="btn-row"><a class="btn" href="${d.hero.primary.href}">${esc(d.hero.primary.label)}</a><a class="btn ghost-light" href="${d.hero.secondary.href}">${esc(d.hero.secondary.label)}</a></div></div></section>`

  const w = d.welcome
  const F = d.facts
  const factsHtml = F ? `<div class="dfacts-wrap"><h3 class="dsub">${esc(F.title)}</h3><dl class="dfacts">${F.items.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl><p class="dnote" role="note">${esc(F.note)}</p></div>` : ''
  const welcomeHtml = `<section class="wrap dwelcome" aria-labelledby="welcome-h"><div class="dwelcome-grid"><div><span class="eyebrow">${esc(w.eyebrow)}</span><h2 id="welcome-h">${esc(w.title)}</h2></div><div class="dwelcome-text">${w.paragraphs.map((p) => `<p>${esc(p)}</p>`).join('')}<p class="dwelcome-close">${esc(w.closing)}</p></div></div>${factsHtml}</section>`
  const exploreHtml = `<section class="dexplore" id="explore" aria-labelledby="explore-h"><div class="wrap"><span class="eyebrow">${esc(d.explore.eyebrow)}</span><h2 id="explore-h">${esc(d.explore.title)}</h2><p class="dlead">${esc(d.explore.intro)}</p>${tilesHtml}</div></section>`

  // ---- language ----
  const L = d.language
  const languageHtml = `<section class="dsec dlang" id="${L.id}" aria-labelledby="${L.id}-h"><div class="wrap"><span class="eyebrow">${esc(L.eyebrow)}</span><h2 id="${L.id}-h">${esc(L.title)}</h2><div class="dlang-intro">${L.intro.map((t) => `<p>${esc(t)}</p>`).join('')}</div><dl class="dphrases">${L.phrases.map((p) => `<div class="dphrase"><dt lang="sw">${esc(p.sw)}</dt><dd>${esc(p.en)}</dd></div>`).join('')}</dl><p class="dnote" role="note">${esc(L.note)}</p></div></section>`

  // ---- Harambee band (the profile's motto, with the HomeAFar link) ----
  const H = d.harambee
  const harambeeImg = photo(H.image, '', { sizes: '100vw' })
  const harambeeHtml = `<section class="dwhy dharambee" id="harambee" aria-labelledby="harambee-h">${harambeeImg ? `<div class="dwhy-bg">${harambeeImg}</div>` : ''}<div class="wrap dwhy-in"><span class="eyebrow">${esc(H.eyebrow)}</span><h2 id="harambee-h">${esc(H.title)}</h2><p class="dlead">${esc(H.text)}</p></div></section>`

  // ---- gallery ----
  const G = d.gallery
  const galleryHtml = `<section class="dsec dgallery" id="${G.id}" aria-labelledby="${G.id}-h"><div class="wrap"><span class="eyebrow">${esc(G.eyebrow)}</span><h2 id="${G.id}-h">${esc(G.title)}</h2><p class="dlead">${esc(G.intro)}</p><div class="dmosaic">${G.images.map((im) => figure(im, im.sector || '', '(min-width:900px) 40vw, 100vw')).filter(Boolean).join('')}</div></div></section>`

  // ---- Kenya and HomeAFar ----
  const T = d.story
  const storyHtml = `<section class="dsec dstory" id="${T.id}" aria-labelledby="${T.id}-h"><div class="wrap"><span class="eyebrow">${esc(T.eyebrow)}</span><h2 id="${T.id}-h">${esc(T.title)}</h2><div class="dstory-grid"><div class="dstory-media">${T.images.map((im) => figure(im, '', '(min-width:900px) 360px, 50vw')).filter(Boolean).join('')}</div><div><ol class="dsteps">${T.steps.map((x) => `<li><span class="dsteps-when">${esc(x.when)}</span><h3>${esc(x.title)}</h3><p>${esc(x.text)}</p></li>`).join('')}</ol><p class="dstory-series">${esc(T.series)} <a href="${T.cta.secondary[1]}">See all countries</a>.</p></div></div><div class="dstory-cta"><div><h3>${esc(T.cta.title)}</h3><p>${esc(T.cta.text)}</p></div><p><a class="btn" href="${T.cta.primary[1]}">${esc(T.cta.primary[0])}</a> <a class="btn ghost" href="${T.cta.secondary[1]}">${esc(T.cta.secondary[0])}</a></p></div></div></section>`

  // ---- FAQ (native <details>, no script) ----
  const Q = d.faq
  const faqHtml = `<section class="dsec dfaq" id="${Q.id}" aria-labelledby="${Q.id}-h"><div class="wrap"><span class="eyebrow">${esc(Q.eyebrow)}</span><h2 id="${Q.id}-h">${esc(Q.title)}</h2><div class="dfaq-list">${Q.items.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</div></div></section>`

  // ---- why visit ----
  const Y = d.why
  const whyImg = photo(Y.image, Y.image.sector, { sizes: '100vw' })
  const whyHtml = `<section class="dwhy" id="${Y.id}" aria-labelledby="${Y.id}-h">${whyImg ? `<div class="dwhy-bg">${whyImg}</div>` : ''}<div class="wrap dwhy-in"><span class="eyebrow">${esc(Y.eyebrow)}</span><h2 id="${Y.id}-h">${esc(Y.title)}</h2><p class="dlead">${esc(Y.text)}</p><ul class="dpillars">${Y.pillars.map((p) => `<li><a href="#${p.target}">${esc(p.label)}</a></li>`).join('')}</ul><p><a class="btn" href="#enquire">${esc(fill(shared.enquiry.button, N))}</a></p></div></section>`

  // ---- enquiry ----
  const E = shared.enquiry
  const opts = (arr) => arr.map((o) => `<option value="${esc(o)}">`).join('')
  const check = (name, value, label, id) => `<label class="dcheck" for="${id}"><input type="checkbox" id="${id}" name="${name}" value="${esc(value)}"/><span>${esc(label)}</span></label>`
  const budget = E.budgetRanges.map((b, i) => `<option value="${i ? esc(b) : ''}">${esc(b)}</option>`).join('')
  const enquiryHtml = `<section class="denq" id="enquire" aria-labelledby="enquire-h"><div class="wrap denq-grid"><div class="denq-intro"><span class="eyebrow">Travel enquiry</span><h2 id="enquire-h">${esc(fill(E.heading, N))}</h2><p>${esc(fill(E.intro, N))}</p><p>${esc(fill(E.intro2, N))}</p><p class="dnote" role="note">${esc(shared.disclosure)}</p></div>
<div class="denq-card"><form class="dform" id="enquiry-form" method="post" action="/api/forms" novalidate data-country="${esc(N)}" data-page="${esc(d.route)}" data-confirmation="${esc(fill(E.confirmation, N))}" aria-describedby="enq-note">
<p class="dform-note" id="enq-note">Fields marked <span aria-hidden="true">*</span><span class="sr-only">with an asterisk</span> are required.</p>
<div class="error" id="enq-error" role="alert" tabindex="-1" hidden></div>
<div class="dfield"><label for="enq-name">Full name <span aria-hidden="true">*</span></label><input id="enq-name" name="name" type="text" autocomplete="name" required maxlength="120" aria-describedby="enq-name-e"/><p class="err" id="enq-name-e" hidden></p></div>
<div class="dfield"><label for="enq-email">Email address <span aria-hidden="true">*</span></label><input id="enq-email" name="email" type="email" inputmode="email" autocomplete="email" required maxlength="200" aria-describedby="enq-email-e"/><p class="err" id="enq-email-e" hidden></p></div>
<div class="dfield"><label for="enq-country">Country of residence <span aria-hidden="true">*</span></label><input id="enq-country" name="country" type="text" list="enq-countries" autocomplete="country-name" required maxlength="80" aria-describedby="enq-country-e"/><datalist id="enq-countries">${opts(shared.countries)}</datalist><p class="err" id="enq-country-e" hidden></p></div>
<fieldset class="dgroup"><legend>Preferred travel dates</legend><div class="drow drow-dates"><div class="dfield"><label for="enq-from">From</label><input id="enq-from" name="date_from" type="date" aria-describedby="enq-dates-e"/></div><div class="dfield"><label for="enq-to">To</label><input id="enq-to" name="date_to" type="date" aria-describedby="enq-dates-e"/></div></div>${check('flexible', 'yes', 'My dates are flexible', 'enq-flex')}<p class="err" id="enq-dates-e" hidden></p></fieldset>
<div class="drow"><div class="dfield"><label for="enq-adults">Adults <span aria-hidden="true">*</span></label><input id="enq-adults" name="adults" type="number" min="1" max="50" value="2" inputmode="numeric" required aria-describedby="enq-adults-e"/><p class="err" id="enq-adults-e" hidden></p></div><div class="dfield"><label for="enq-children">Children</label><input id="enq-children" name="children" type="number" min="0" max="50" value="0" inputmode="numeric" aria-describedby="enq-children-e"/><p class="err" id="enq-children-e" hidden></p></div></div>
<fieldset class="dgroup" aria-describedby="enq-dest-e"><legend>Destinations <span aria-hidden="true">*</span> <small>Choose as many as you like</small></legend><div class="dchecks">${d.enquiry.destinations.map((x, i) => check('destinations', x, x, `enq-d${i}`)).join('')}</div><p class="err" id="enq-dest-e" hidden></p></fieldset>
<fieldset class="dgroup" aria-describedby="enq-exp-e"><legend>Type of experience <span aria-hidden="true">*</span> <small>Choose as many as you like</small></legend><div class="dchecks">${d.enquiry.experiences.map((x, i) => check('experiences', x.value, x.label, `enq-x${i}`)).join('')}</div><p class="err" id="enq-exp-e" hidden></p></fieldset>
<div class="dfield"><label for="enq-budget">Estimated budget per person (${esc(E.budgetCurrency)}), optional</label><select id="enq-budget" name="budget" aria-describedby="enq-budget-h">${budget}</select><p class="dhint" id="enq-budget-h">${esc(E.budgetNote)}</p></div>
<div class="dfield"><label for="enq-details">Additional details</label><textarea id="enq-details" name="details" rows="4" maxlength="1500" aria-describedby="enq-details-h"></textarea><p class="dhint" id="enq-details-h">Interests, accommodation preferences, accessibility needs or anything else we should know.</p></div>
<div class="dtrap" aria-hidden="true"><label>Leave this empty<input type="text" name="contact_pref" tabindex="-1" autocomplete="off"/></label></div>
<div class="dfield dconsent"><label class="dcheck" for="enq-consent"><input id="enq-consent" name="consent" type="checkbox" value="yes" required aria-describedby="enq-consent-e"/><span>I agree that HomeAFar may use my details to respond to this enquiry and, where appropriate, share them with one relevant local tourism partner, as described in the <a href="/privacy">privacy notice</a>. <span aria-hidden="true">*</span></span></label><p class="err" id="enq-consent-e" hidden></p></div>
<p class="dhint">${esc(E.privacyNote)}</p>
<button class="btn" type="submit">${esc(E.button.replace('{country}', N))}</button>
</form>
<div class="dthanks" id="enq-thanks" role="status" tabindex="-1" hidden><span class="dthanks-ico">${icon('check', 28)}</span><h3>Enquiry received</h3><p id="enq-thanks-msg"></p><p><a class="btn ghost" href="/tourism-to-africa">Back to Tourism to Africa</a></p></div></div></div></section>`

  // ---- document ----
  const url = `${siteBase}${d.route}`
  const ld = [
    orgLd, siteLd,
    `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: `${siteBase}/` },
      { '@type': 'ListItem', position: 2, name: 'Tourism to Africa', item: `${siteBase}/tourism-to-africa` },
      { '@type': 'ListItem', position: 3, name: N, item: url }] })}</script>`,
    `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'TouristDestination', name: N, description: d.meta.description, url, containedInPlace: { '@type': 'Place', name: d.region } })}</script>`,
    `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: d.faq.items.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) })}</script>`,
  ].join('\n')
  const html = `${headHtml({ title: d.meta.title, description: d.meta.description, url, ld })}
<body><div id="root">${header}<main id="main"><div class="page dpage">${heroHtml}${jump}${welcomeHtml}${exploreHtml}
${harambeeHtml}
${body}
${galleryHtml}
${languageHtml}
${storyHtml}
${faqHtml}
${whyHtml}
${enquiryHtml}</div></main>${footer}<button type="button" class="totop" aria-label="Back to top" tabindex="-1">↑</button></div>
<noscript><p style="font-family:sans-serif;padding:24px;max-width:36em;margin:auto">The enquiry form needs JavaScript. Please enable it, or email homeafar26@gmail.com.</p></noscript>
</body>
</html>
`
  mkdirSync(join(root, 'tourism-to-africa'), { recursive: true })
  writeFileSync(join(root, 'tourism-to-africa', `${d.slug}.html`), html)
  console.log(`built tourism-to-africa/${d.slug}.html (${(html.length / 1024).toFixed(1)} KB)` + (missing.length ? `\n  photos not found yet (shown as placeholders): ${[...new Set(missing)].join(', ')}` : ''))
}


// ---- the Tourism to Africa hub page (/tourism-to-africa) -------------------------------------------------
// Content lives in data/destinations/_hub.json. Photos are referenced from /images, so nothing is stored twice.
function buildHub() {
  const d = JSON.parse(read('data/destinations/_hub.json'))
  const url = `${siteBase}/tourism-to-africa`
  const pic = (img, sizes, { eager = false, cls = '' } = {}) => {
    const base = `/images/${img.ref}`
    const srcset = img.widths.map((w) => `${base}-${w}.webp ${w}w`).join(', ')
    const src = `${base}-${eager ? img.widths[img.widths.length - 1] : img.widths.includes(1200) ? 1200 : img.widths[img.widths.length - 1]}.webp`
    const lead = eager ? '<img class="hero-img"' : cls ? `<img class="${cls}"` : '<img'
    return `${lead} src="${src}" srcset="${srcset}" sizes="${sizes}" width="${img.width}" height="${img.height}" alt="${esc(img.alt)}" style="--pos:${esc(img.pos || '50% 50%')}"${eager ? ' fetchpriority="high" decoding="async"' : ' loading="lazy" decoding="async"'}/>`
  }
  const btn = (pair, cls = 'btn') => `<a class="${cls}" href="${pair[1]}">${esc(pair[0])}</a>`
  const H = d.hero
  const crumb = `<nav class="crumbs" aria-label="Breadcrumb"><a href="/">${icon('house', 15)}Home</a>${icon('chevron', 14)}<span aria-current="page">Tourism to Africa</span></nav>`
  const heroHtml = `<section class="hero dhero"><picture><source media="(max-width:699px)" srcset="${H.image.widths.map((w) => `/images/${H.image.ref}-${w}.webp ${w}w`).join(', ')}" sizes="100vw"/>${pic(H.image, '100vw', { eager: true })}</picture><div class="wrap hero-text">${crumb}<h1>${esc(H.title)}</h1><p class="lead">${esc(H.lead)}</p><p class="dhero-sub">${esc(H.sub)}</p><div class="btn-row">${btn(H.primary)}${btn(H.secondary, 'btn ghost-light')}</div></div></section>`

  const I = d.intro
  const introHtml = `<section class="wrap dwelcome" aria-labelledby="intro-h"><div class="dwelcome-grid"><div><span class="eyebrow">${esc(I.eyebrow)}</span><h2 id="intro-h">${esc(I.title)}</h2></div><div class="dwelcome-text">${I.paragraphs.map((t) => `<p>${esc(t)}</p>`).join('')}<p class="dnote" role="note">${esc(I.note)}</p></div></div></section>`

  const F = d.feature
  const featureHtml = `<section class="dsec hub-feature" id="${F.id}" aria-labelledby="${F.id}-h"><div class="wrap hub-feature-grid"><div class="hub-mosaic">${F.images.map((im, i) => `<figure class="dfig">${pic(im, i ? '(min-width:900px) 24vw, 50vw' : '(min-width:900px) 48vw, 100vw')}</figure>`).join('')}</div><div class="hub-feature-text"><span class="eyebrow">${esc(F.eyebrow)}</span><h2 id="${F.id}-h">${esc(F.title)}</h2><p class="dlead">${esc(F.text)}</p><ul class="hub-pills">${F.pills.map(([label, id]) => `<li><a href="/tourism-to-africa/kenya#${id}">${esc(label)}</a></li>`).join('')}</ul><div class="btn-row">${btn(F.primary)}${btn(F.secondary, 'btn ghost')}</div></div></div></section>`

  const S = d.strands
  const strandsHtml = `<section class="dsec hub-strands" aria-labelledby="strands-h"><div class="wrap"><span class="eyebrow">${esc(S.eyebrow)}</span><h2 id="strands-h">${esc(S.title)}</h2><ul class="hub-cards">${S.items.map((c) => `<li class="hub-card"><div class="hub-card-media">${pic(c.image, '(min-width:900px) 380px, (min-width:600px) 50vw, 100vw')}</div><div class="hub-card-body"><h3>${esc(c.title)}</h3><p>${esc(c.text)}</p>${c.tag ? `<span class="hub-tag">${esc(c.tag)}</span>` : ''}</div></li>`).join('')}</ul></div></section>`

  const B = d.band
  const bandHtml = `<section class="dwhy dharambee hub-band" aria-labelledby="band-h"><div class="dwhy-bg">${pic(B.image, '100vw')}</div><div class="wrap dwhy-in"><h2 id="band-h">${esc(B.title)}</h2><p class="dlead">${esc(B.text)}</p></div></section>`

  const A = d.approach
  const col = (c, cls) => `<div class="hub-col ${cls}"><h3>${esc(c.title)}</h3><ul>${c.items.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>`
  const approachHtml = `<section class="dsec hub-approach" aria-labelledby="approach-h"><div class="wrap"><span class="eyebrow">${esc(A.eyebrow)}</span><h2 id="approach-h">${esc(A.title)}</h2><div class="hub-compare">${col(A.do, 'hub-do')}${col(A.not, 'hub-not')}</div></div></section>`

  const P = d.plan
  const planHtml = `<section class="dsec hub-plan" aria-labelledby="plan-h"><div class="wrap"><span class="eyebrow">${esc(P.eyebrow)}</span><h2 id="plan-h">${esc(P.title)}</h2><p class="dlead">${esc(P.intro)}</p><a class="hub-link" href="${P.link.href}" target="_blank" rel="noopener noreferrer"><strong>${esc(P.link.title)}</strong><span>${esc(P.link.text)}</span><em>${esc(P.link.cta)}</em></a></div></section>`

  const Q = d.faq
  const faqHtml = `<section class="dsec dfaq" id="faq" aria-labelledby="faq-h"><div class="wrap"><span class="eyebrow">${esc(Q.eyebrow)}</span><h2 id="faq-h">${esc(Q.title)}</h2><div class="dfaq-list">${Q.items.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</div></div></section>`

  const C = d.cta
  const ctaHtml = `<section class="dsec hub-cta" aria-labelledby="cta-h"><div class="wrap"><div class="dstory-cta"><div><h3 id="cta-h">${esc(C.title)}</h3><p>${esc(C.text)}</p></div><p>${btn(C.primary)} ${btn(C.secondary, 'btn ghost')}</p></div><p class="hub-also"><span>Also explore</span>${C.also.map(([l, h]) => `<a href="${h}">${esc(l)}</a>`).join('')}</p></div></section>`

  const ld = [orgLd, siteLd,
    `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Home', item: `${siteBase}/` }, { '@type': 'ListItem', position: 2, name: 'Tourism to Africa', item: url }] })}</script>`,
    `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: Q.items.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) })}</script>`,
  ].join('\n')
  const html = `${headHtml({ title: d.meta.title, description: d.meta.description, url, ld })}
<body><div id="root">${header}<main id="main"><div class="page dpage">${heroHtml}${introHtml}
${featureHtml}
${strandsHtml}
${bandHtml}
${approachHtml}
${planHtml}
${faqHtml}
${ctaHtml}</div></main>${footer}<button type="button" class="totop" aria-label="Back to top" tabindex="-1">↑</button></div>
</body>
</html>
`
  writeFileSync(join(root, 'tourism-to-africa.html'), html)
  console.log(`built tourism-to-africa.html (${(html.length / 1024).toFixed(1)} KB)`)
}

const only = process.argv.slice(2)
for (const f of readdirSync(join(root, 'data', 'destinations'))) {
  if (!f.endsWith('.json') || f.startsWith('_')) continue
  if (only.length && !only.includes(f.replace(/\.json$/, ''))) continue
  buildCountry(f)
}
if (!only.length || only.includes('hub')) buildHub()
