// Integrity + backend tests. No dependencies: runs on Node 18+ with `npm test`.
//
// This project is a prebuilt static site, so these tests check what can actually
// break a deployment: missing files, broken internal links, missing SEO tags,
// invalid JSON config, leaked secrets, and the behaviour of the form API.
import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs"
import { join, extname } from "node:path"
import { fileURLToPath } from "node:url"
import { createRequire } from "node:module"

const root = fileURLToPath(new URL("..", import.meta.url))
const require = createRequire(import.meta.url)
const read = (p) => readFileSync(join(root, p), "utf8")
const exists = (p) => existsSync(join(root, p.replace(/^\/+/, "")))

const ROUTES = [
  "/", "/about", "/contact", "/events", "/get-involved", "/opportunities", "/privacy",
  "/protection-and-justice", "/safe-landing", "/stories-from-afar", "/tourism-to-africa",
  "/womens-health", "/beyond-the-borders", "/tourism-to-africa/kenya",
]
const fileForRoute = (r) => (r === "/" ? "index.html" : `${r.slice(1)}.html`)
const pageFiles = ROUTES.map(fileForRoute)

function walk(dir, out = []) {
  for (const name of readdirSync(join(root, dir))) {
    if (name === "node_modules" || name === ".git") continue
    const rel = join(dir, name)
    statSync(join(root, rel)).isDirectory() ? walk(rel, out) : out.push(rel)
  }
  return out
}

test("every route has a prerendered HTML file", () => {
  for (const f of [...pageFiles, "404.html"]) assert.ok(exists(f), `missing ${f}`)
})

test("every page has title, description, canonical, social tags and one h1", () => {
  for (const f of pageFiles) {
    const html = read(f)
    assert.match(html, /<title>[^<]{5,}<\/title>/, `${f}: title`)
    assert.match(html, /<meta[^>]+name="description"[^>]+content="[^"]{30,}"/, `${f}: description`)
    assert.match(html, /<link[^>]+rel="canonical"/, `${f}: canonical`)
    assert.match(html, /property="og:title"/, `${f}: og:title`)
    assert.match(html, /property="og:image"/, `${f}: og:image`)
    assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, `${f}: exactly one h1`)
    assert.match(html, /<html[^>]+lang="/, `${f}: html lang`)
  }
})


test("every <img> has an alt attribute", () => {
  for (const f of pageFiles) {
    for (const tag of read(f).match(/<img\b[^>]*>/g) || []) {
      assert.match(tag, /\balt=/, `${f}: image without alt: ${tag.slice(0, 90)}`)
    }
  }
})

test("local links, scripts, styles and images in the HTML resolve", () => {
  const routes = new Set(ROUTES)
  for (const f of [...pageFiles, "404.html"]) {
    const html = read(f)
    const urls = new Set()
    for (const m of html.matchAll(/\b(?:href|src)="(\/[^"#?]*)/g)) urls.add(m[1])
    for (const m of html.matchAll(/\b(?:srcset|imagesrcset)="([^"]+)"/g)) {
      for (const part of m[1].split(",")) urls.add(part.trim().split(/\s+/)[0])
    }
    for (const u of urls) {
      if (!u.startsWith("/") || u.startsWith("//")) continue
      if (u === "/__forms.html" || u.startsWith("/api/")) continue
      const clean = u.replace(/\/$/, "") || "/"
      const ok = routes.has(clean) || exists(u)
      assert.ok(ok, `${f}: broken local reference ${u}`)
    }
  }
})

test("removed mobile overrides stay out of every page", () => {
  for (const f of [...pageFiles, "404.html"]) {
    const html = read(f)
    assert.doesNotMatch(html, /layout-polish-20261119\.css|mobile-hero-image\.js/, `${f}: stale layout or image override`)
  }
  assert.ok(!exists("assets/layout-polish-20261119.css"), "redundant layout stylesheet is removed")
  assert.ok(!exists("assets/mobile-hero-image.js"), "responsive hero image override is removed")
})

test("every photo registered in the app bundle exists at every listed width", () => {
  const registry = /F\("([^"]+)","([^"]+)",\[([0-9,]+)\]/g
  let checked = 0
  for (const bundle of readdirSync(join(root, "assets")).filter((n) => n.endsWith(".js"))) {
    for (const m of read(`assets/${bundle}`).matchAll(registry)) {
      for (const w of m[3].split(",")) {
        assert.ok(exists(`images/${m[1]}/${m[2]}-${w}.webp`), `${bundle}: missing images/${m[1]}/${m[2]}-${w}.webp`)
        checked++
      }
    }
  }
  assert.ok(checked > 50, "expected to find the photo registry")
})

test("CSS url() references resolve", () => {
  for (const css of readdirSync(join(root, "assets")).filter((n) => n.endsWith(".css"))) {
    for (const m of read(`assets/${css}`).matchAll(/url\((?:"|')?(\/[^)"'?#]+)/g)) {
      assert.ok(exists(m[1]), `${css}: missing ${m[1]}`)
    }
  }
})

test("legacy font fallbacks are removed and the IndexNow key is public", () => {
  const css = read("assets/index-fast5.css")
  assert.doesNotMatch(css, /\.woff\)|cyrillic|vietnamese/)
  assert.ok(!exists("assets/quicksand-vietnamese-400-normal-cyvzrxrj.woff2"))
  const keyFile = read("1546e35541a34403b8dd38cdd84ddf4c.txt").trim()
  assert.equal(keyFile, "1546e35541a34403b8dd38cdd84ddf4c")
})

test("sitemap.xml and robots.txt are generated for the serving domain, with no domain hard-coded", () => {
  const seo = require("../api/seo.js")
  assert.deepEqual([...seo.ROUTES].sort(), [...ROUTES].sort(), "api/seo.js route list matches the site routes")
  const run = (f, host) => {
    let out = { headers: {} }
    const res = { setHeader: (k, v) => (out.headers[k] = v), end: (b) => (out.body = b), statusCode: 0 }
    seo({ url: `/api/seo?f=${f}`, headers: { host } }, res)
    return { ...out, status: res.statusCode }
  }
  const sm = run("sitemap", "example-preview.vercel.app")
  assert.equal(sm.status, 200)
  const locs = [...sm.body.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1])
  assert.equal(locs.length, ROUTES.length)
  for (const l of locs) assert.ok(l.startsWith("https://example-preview.vercel.app"), `sitemap uses the serving host: ${l}`)
  const rb = run("robots", "www.some-new-domain.org")
  assert.match(rb.body, /Sitemap: https:\/\/www\.some-new-domain\.org\/sitemap\.xml/)
  assert.equal(run("sitemap", "bad host/\"<x>").body.includes("<loc>/"), true, "unsafe host is ignored, never reflected")
  const rw = JSON.parse(read("vercel.json")).rewrites.map((r) => `${r.source}>${r.destination}`)
  assert.ok(rw.includes("/sitemap.xml>/api/seo?f=sitemap") && rw.includes("/robots.txt>/api/seo?f=robots"))
  assert.ok(rw.includes("/api/indexnow.txt>/api/seo?f=indexnow"), "IndexNow key route is configured")
  assert.ok(!exists("sitemap.xml") && !exists("robots.txt"), "static copies would shadow the generated ones")
})

test("static SEO metadata uses the production canonical domain", () => {
  for (const f of pageFiles) {
    const html = read(f)
    assert.match(html, /<link rel="canonical" href="https:\/\/www\.homeafar\.org\/[^"]*" \/>/, `${f}: canonical URL`)
    assert.match(html, /<meta property="og:url" content="https:\/\/www\.homeafar\.org\/[^"]*" \/>/, `${f}: Open Graph URL`)
    assert.match(html, /<meta property="og:image" content="https:\/\/www\.homeafar\.org\/[^"]*" \/>/, `${f}: Open Graph image`)
    assert.doesNotMatch(html, /homeafar-website-khaki\.vercel\.app|home-a-far\.vercel\.app/, `${f}: stale preview URL`)
  }
})

test("every JS chunk import and dynamic import resolves to a real file", () => {
  for (const f of walk("assets").filter((n) => n.endsWith(".js"))) {
    for (const m of read(f).matchAll(/["'`]\.\/([A-Za-z0-9_.-]+\.(?:js|css))["'`]/g)) assert.ok(exists(`assets/${m[1]}`), `${f} imports missing assets/${m[1]}`)
  }
})

test("leadership titles are exact and shown consistently", () => {
  const expected = [
    ["Murugi Njiru", "Founder &amp; CEO"],
    ["Charles Marcell", "Co-Founder, Director of Strategy and Technology"],
    ["Eunice Wangui", "Event Experience Lead"],
  ]
  const about = read("about.html")
  let at = -1
  for (const [name, role] of expected) {
    const i = about.indexOf(`<h3>${name}</h3><p class="role">${role}</p>`)
    assert.ok(i > at, `${name} / ${role} missing or out of order on About`)
    at = i
  }
  const bundle = read(readdirSync(join(root, "assets")).map((n) => `assets/${n}`).find((n) => /assets\/index-[^.]+\.js$/.test(n)))
  for (const old of ["Chief Executive Officer", "Events and Experiences Lead", "Technical Co-Founder"]) {
    assert.ok(!bundle.includes(old) && !about.includes(old), `old title still present: ${old}`)
  }
})

test("tagline is spelled one way everywhere and the founder story is told once", () => {
  for (const f of [...pageFiles, "404.html"]) assert.ok(!/find Each Other/.test(read(f)), `${f}: tagline capitalisation`)
  for (const f of walk("assets").filter((n) => n.endsWith(".js"))) assert.ok(!/find Each Other/.test(read(f)), `${f}: tagline capitalisation`)
  const body = (f) => read(f).replace(/<script[\s\S]*?<\/script>/g, "")
  assert.equal((body("about.html").match(/The Story Behind HomeAFar/g) || []).length, 1, "story heading appears once on About")
  assert.match(body("about.html"), /<p class="story-close">Home is wherever we find each other\.<\/p>/)
  for (const f of pageFiles.filter((p) => p !== "about.html")) assert.ok(!/inspired by the journey of its founder/.test(body(f)), `${f}: founder story repeated`)
  assert.ok(!/She came to believe that home is also the belonging/.test(body("index.html")), "home page must not retell the story")
})

test("active page chunks use the same React runtime", () => {
  const activeBundle = "index-cms-reactfix-20261204.js"
  const staleBundles = /index-cms8-20261201\.js|index-cms-498d98c4-20261203\.js/
  let appPages = 0
  for (const f of [...pageFiles, "404.html"]) {
    const entrypoint = read(f).match(/<script type="module" crossorigin src="\/assets\/(index-cms[^"]+\.js)"/)?.[1]
    if (!entrypoint) continue
    appPages++
    assert.equal(entrypoint, activeBundle, `${f}: active bundle`)
  }
  assert.ok(appPages > 0, "expected public app pages to have an entrypoint")

  const visited = new Set()
  const visit = (file) => {
    if (visited.has(file)) return
    visited.add(file)
    const source = read(`assets/${file}`)
    assert.doesNotMatch(source, staleBundles, `${file}: stale app runtime`)
    for (const match of source.matchAll(/(?:from\s*|import\s*\()\s*["']\.\/(index-cms[^"']+\.js)["']/g)) {
      assert.equal(match[1], activeBundle, `${file}: all chunks must share the active app runtime`)
    }
    for (const match of source.matchAll(/(?:from\s*|import\s*\()\s*["']\.\/([^"']+\.js)["']/g)) {
      if (match[1] === file) continue
      assert.ok(exists(`assets/${match[1]}`), `${file}: missing imported chunk ${match[1]}`)
      visit(match[1])
    }
  }
  visit(activeBundle)
})

test("concise founder story is on About exactly once, ending with the tagline", () => {
  const about = read("about.html")
  const indexFile = about.match(/src="\/assets\/(index-[^"]+\.js)"/)?.[1]
  assert.ok(indexFile, "active app bundle is referenced in about.html")
  const indexJs = read(`assets/${indexFile}`)
  const aboutFile = indexJs.match(/import\("\.\/(about-[^"]+\.js)"\)/)?.[1]
  assert.ok(aboutFile, "active About bundle is imported by the app")
  const aboutJs = read(`assets/${aboutFile}`)
  const paras = read("scripts/founder-story.txt").split("\n").map((l) => l.trim()).filter(Boolean)
  assert.equal(paras.length, 2)
  for (const p of paras) {
    assert.equal(about.split(`<p>${p}</p>`).length - 1, 1, `story paragraph missing or repeated in about.html: ${p.slice(0, 40)}`)
    assert.ok(aboutJs.includes(JSON.stringify(p)), `story paragraph missing from About script: ${p.slice(0, 40)}`)
  }
  assert.ok(about.indexOf(paras[1]) < about.indexOf('<p class="story-close">Home is wherever we find each other.</p>'))
  assert.ok(!/journey beyond her home country|Moving to Romania introduced her/.test(about), "personal travel details should not appear in the story")
  for (const f of pageFiles.filter((p) => p !== "about.html")) assert.ok(!read(f).includes(paras[0]), `${f}: story repeated`)
})

test("the Nairobi skyline on the Kenya page is responsive, with all sizes on disk", () => {
  const k = read("tourism-to-africa/kenya.html")
  const fig = k.match(/<img [^>]*nairobi-skyline-1200\.webp[^>]*>/)
  assert.ok(fig, "skyline photo present in the prerendered Kenya page")
  assert.match(fig[0], /srcset="[^"]*nairobi-skyline-480\.webp 480w[^"]*1600w"/)
  assert.match(fig[0], /sizes="[^"]+"/)
  assert.match(fig[0], /alt="Nairobi skyline[^"]{20,}"/)
  assert.match(fig[0], /width="\d+" height="\d+"/)
  for (const w of [480, 800, 1200, 1600]) {
    assert.ok(exists(`images/selected/stock/nairobi-skyline-${w}.webp`), `missing nairobi-skyline-${w}.webp`)
    assert.ok(statSync(join(root, `images/selected/stock/nairobi-skyline-${w}.webp`)).size < 300 * 1024, `nairobi-skyline-${w}.webp is not web-optimised`)
  }
})

test("there is exactly one Kenya page: the old profile URL is gone and redirects permanently", () => {
  assert.ok(!exists("beyond-the-borders/kenya.html"), "the old Kenya profile page must not be deployed as a duplicate")
  const v = JSON.parse(read("vercel.json"))
  for (const source of ["/beyond-the-borders/kenya", "/beyond-the-borders/kenya.html"]) {
    const r = v.redirects.find((x) => x.source === source)
    assert.ok(r, `${source} needs a redirect`)
    assert.equal(r.destination, "/tourism-to-africa/kenya")
    assert.equal(r.permanent, true)
  }
  const kenya = read("tourism-to-africa/kenya.html")
  assert.equal((kenya.match(/<link rel="canonical"/g) || []).length, 1)
  assert.match(kenya, /<link rel="canonical" href="https:\/\/[^"]+\/tourism-to-africa\/kenya"/)
  const seo = read("api/seo.js")
  assert.ok(!seo.includes("/beyond-the-borders/kenya"), "sitemap must not list the redirected URL")
  assert.ok(seo.includes("/tourism-to-africa/kenya"))
  assert.ok(!read("scripts/submit-indexing.mjs").includes("/beyond-the-borders/kenya"))
  for (const f of [...pageFiles, "404.html"]) assert.ok(!read(f).includes("/beyond-the-borders/kenya"), `${f}: still links to the old Kenya URL`)
  assert.ok(!read("assets/index-cms8-20261201.js").match(/["'`]\/beyond-the-borders\/kenya["'`]/), "the app still routes or links to the old Kenya URL")
})

test("the unified Kenya page carries both pages' content", () => {
  const k = read("tourism-to-africa/kenya.html")
  for (const id of ["explore", "harambee", "wildlife-safari", "beaches-coast", "nature-adventure", "culture-heritage", "food-culinary", "agricultural-tourism", "kenyan-coffee", "city-lifestyle", "gallery", "language", "homeafar", "faq", "why-visit", "enquire"]) {
    assert.match(k, new RegExp(`<section[^>]* id="${id}"`), `missing section #${id}`)
  }
  for (const text of ["Kenya at a glance", "12 December 1963", "Harambee. Let us all pull together.", "5,199 m", "gengetone", "Sheng", "Hakuna matata", "Where our story begins", "Murugi Njiru", "Do I need a visa?", "Know Kenya from the inside?", "Travel enquiry"]) {
    assert.ok(k.includes(text), `missing content: ${text}`)
  }
  assert.match(k, /action="\/api\/forms"/)
  assert.equal((k.match(/<h1[ >]/g) || []).length, 1)
  for (const img of k.match(/<img\b[^>]*>/g)) {
    if (/\/images\/brand\//.test(img)) continue
    assert.match(img, /alt="[^"]{8,}"/, `photo without meaningful alt: ${img.slice(0, 90)}`)
    assert.match(img, /width="\d+" height="\d+"/, `photo without dimensions: ${img.slice(0, 90)}`)
  }
})

test("hero images use browser priority without stale responsive preload hints", () => {
  for (const f of pageFiles) {
    const html = read(f)
    assert.doesNotMatch(html, /<link rel="preload" as="image"/i, `${f}: stale responsive image preload`)
    const hero = html.match(/<img class="hero-img"[^>]*>/i)
    if (hero) assert.match(hero[0], /fetchpriority="high"/, `${f}: hero should retain high fetch priority`)
  }
})

test("public pages defer non-hero photos and preload only critical fonts", () => {
  for (const f of [...pageFiles, "404.html"]) {
    const html = read(f)
    for (const tag of html.match(/<img\b[^>]*>/g) || []) {
      if (/class="hero-img"/.test(tag) || /\/images\/brand\//.test(tag)) continue
      assert.match(tag, /\bloading="lazy"/, `${f}: below-the-fold photo should be lazy-loaded`)
      assert.match(tag, /\bdecoding="async"/, `${f}: photo should decode asynchronously`)
    }
    const fontPreloads = html.match(/<link rel="preload" as="font"[^>]*>/g) || []
    assert.equal(fontPreloads.length, 3, `${f}: avoid preloading non-critical font styles`)
    assert.doesNotMatch(html, /cormorant-garamond-latin-700-italic-1ifp4r4a\.woff2/, `${f}: italic font should load on demand`)
  }
})

test("JSON files and JSON-LD blocks are valid", () => {
  for (const f of ["vercel.json", "listings.json", "package.json"]) JSON.parse(read(f))
  for (const f of pageFiles) {
    for (const m of read(f).matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
      assert.doesNotThrow(() => JSON.parse(m[1]), `${f}: invalid JSON-LD`)
    }
  }
})

test("vercel.json rewrites point at files that exist", () => {
  const { rewrites } = JSON.parse(read("vercel.json"))
  assert.ok(rewrites.some((r) => r.source === "/__forms" && r.destination === "/api/forms"), "clean URL form action must resolve")
  assert.ok(rewrites.some((r) => r.source === "/__forms.html" && r.destination === "/api/forms"), "legacy form action must resolve")
  for (const r of rewrites) {
    const dest = r.destination.replace(/^\//, "").split("?")[0]
    assert.ok(exists(dest) || exists(`${dest}.js`), `rewrite target missing: ${r.destination}`)
  }
})

test("no secrets are committed", () => {
  const patterns = [/re_[A-Za-z0-9]{20,}/, /sk-[A-Za-z0-9]{20,}/, /eyJ[A-Za-z0-9_-]{30,}\.[A-Za-z0-9_-]{30,}/]
  const textExt = new Set([".js", ".mjs", ".json", ".html", ".css", ".md", ".txt", ".xml", ".example", ""])
  for (const f of walk(".")) {
    if (f.startsWith("images") || f.startsWith(".git")) continue
    if (!textExt.has(extname(f)) && !f.endsWith(".env.example")) continue
    const text = read(f)
    for (const p of patterns) assert.ok(!p.test(text), `possible secret in ${f} (${p})`)
  }
  assert.ok(!exists(".env"), ".env must not be shipped")
})

// ---- Form API (api/forms.js) with a stubbed Resend call --------------------

function call(handler, { method = "POST", body = {} } = {}) {
  return new Promise((resolve) => {
    const res = {
      statusCode: 200,
      headers: {},
      setHeader(k, v) { this.headers[k] = v },
      status(c) { this.statusCode = c; return this },
      json(d) { resolve({ status: this.statusCode, body: d, headers: this.headers }) },
    }
    handler({ method, body }, res)
  })
}

test("form API behaves correctly", async (t) => {
  const handler = require("../api/forms.js")
  const realFetch = globalThis.fetch
  const realKey = process.env.RESEND_API_KEY
  const realError = console.error
  console.error = () => {}
  t.after(() => {
    globalThis.fetch = realFetch
    console.error = realError
    if (realKey === undefined) delete process.env.RESEND_API_KEY
    else process.env.RESEND_API_KEY = realKey
  })
  const valid = { "form-name": "contact", name: "Ada", email: "ada@example.com", message: "Hello", consent: "on" }
  let sent = []
  globalThis.fetch = async (url, opts) => { sent.push({ url, opts }); return { ok: true, status: 200, text: async () => "" } }

  assert.equal((await call(handler, { method: "GET" })).status, 405, "GET rejected")
  assert.equal((await call(handler, { body: { ...valid, "form-name": "nope" } })).status, 400, "unknown form rejected")
  assert.equal((await call(handler, { body: { ...valid, email: "not-an-email" } })).status, 400, "bad email rejected")

  delete process.env.RESEND_API_KEY
  assert.equal((await call(handler, { body: valid })).status, 500, "missing API key is reported, not hidden")

  process.env.RESEND_API_KEY = "test-key"
  sent = []
  assert.equal((await call(handler, { body: { ...valid, website: "http://spam" } })).status, 200, "honeypot answers 200")
  assert.equal(sent.length, 0, "honeypot must not send email")

  const ok = await call(handler, { body: valid })
  assert.equal(ok.status, 200)
  assert.equal(sent.length, 1)
  assert.equal(sent[0].url, "https://api.resend.com/emails")
  const payload = JSON.parse(sent[0].opts.body)
  assert.equal(payload.reply_to, "ada@example.com")
  assert.match(payload.text, /message: Hello/)
  assert.ok(sent[0].opts.signal instanceof AbortSignal, "provider call must be bounded by a timeout")

  const crlf = await call(handler, { body: { ...valid, "form-name": "newsletter" } })
  assert.equal(crlf.status, 200)
  assert.ok(!/[\r\n]/.test(JSON.parse(sent.at(-1).opts.body).subject), "subject has no line breaks")

  globalThis.fetch = async () => ({ ok: false, status: 403, text: async () => "denied" })
  assert.equal((await call(handler, { body: valid })).status, 502, "provider rejection surfaces as 502")
  globalThis.fetch = async () => { throw new Error("network down") }
  assert.equal((await call(handler, { body: valid })).status, 502, "network failure surfaces as 502")
  globalThis.fetch = async () => { throw new DOMException("The operation timed out", "TimeoutError") }
  assert.equal((await call(handler, { body: valid })).status, 502, "provider timeout surfaces as 502")
})

test("public forms submit to the canonical API endpoint", () => {
  assert.match(read("assets/index-cms8-20261201.js"), /fetch\("\/api\/forms"/, "the browser must post forms directly to /api/forms")
  assert.doesNotMatch(read("assets/index-cms8-20261201.js"), /fetch\("\/__forms\.html"/, "the browser must not depend on the legacy form rewrite")
  assert.doesNotMatch(read("assets/index-cms8-20261201.js"), /Ei\.hasChildNodes\(\)\?sd/, "the app must not hydrate mismatched prerendered markup")
  const bundle = "assets/index-cms8-20261201.js"
  assert.doesNotMatch(read(bundle), /p\.get\("website"\)/, `${bundle}: mobile autofill must not trigger the submission honeypot bypass`)
  assert.doesNotMatch(read(bundle), /name:"website"/, `${bundle}: the submission form must not expose a website honeypot`)
})

test("removed admin code is gone and nothing references it", () => {
  const files = walk("assets").filter((f) => /\.(js|css)$/.test(f))
  for (const f of files) assert.doesNotMatch(read(f), /admin-[a-z0-9_]+\.(js|css)|main-[a-z0-9]+\.js|\/api\/admin/, `${f} references removed admin code`)
  assert.ok(!files.some((f) => /admin-|main-/.test(f)), "admin/main chunks should not ship")
})

test("security headers are configured", () => {
  const h = JSON.parse(read("vercel.json")).headers[0].headers.map((x) => x.key)
  for (const k of ["Content-Security-Policy", "X-Frame-Options", "Permissions-Policy", "X-Content-Type-Options"]) assert.ok(h.includes(k), k)
})

test("form API rejects cross-site browser posts", async () => {
  const handler = require("../api/forms.js")
  const res = { code: 0, status(c) { this.code = c; return this }, json() { return this }, setHeader() {} }
  await handler({ method: "POST", headers: { origin: "https://evil.example", host: "homeafar.example" }, body: { "form-name": "contact", email: "a@b.co" } }, res)
  assert.equal(res.code, 403)
})

// ---- Admin dashboard -------------------------------------------------------

test("admin app is routed, not indexed, and not in the public sitemap", () => {
  const v = JSON.parse(read("vercel.json"))
  assert.ok(v.rewrites.some((r) => r.source === "/admin" && r.destination === "/admin-app.html"))
  assert.ok(v.rewrites.some((r) => r.source === "/admin/:path*"))
  for (const route of ["messages", "membership", "volunteers", "partnerships", "events", "registrations", "stories", "opportunities", "content", "newsletter", "activity"]) {
    const page = `admin/${route}.html`
    assert.ok(exists(page), `${page} must make direct navigation and refresh work on Vercel`)
    assert.match(read(page), /\/admin-assets\/admin\.js/, `${page} must load the admin app`)
  }
  assert.ok(!v.redirects.some((r) => r.source === "/admin"), "/admin must no longer redirect home")
  assert.ok(v.headers.some((h) => h.source.startsWith("/admin") && h.headers.some((x) => x.key === "X-Robots-Tag")))
  assert.match(read("admin-app.html"), /noindex/)
  const seo = read("api/seo.js")
  assert.match(seo, /Disallow: \/admin/, "robots.txt must disallow /admin")
  assert.ok(!/['"`]\/admin/.test(seo.replace(/Disallow: \/admin/g, "")), "sitemap must not list admin")
})

test("service-role key is never referenced by anything served to browsers", () => {
  const served = [...walk("admin-assets"), "admin-app.html", ...walk("assets").filter((f) => /\.(js|html|css)$/.test(f))]
  for (const f of served) assert.ok(!/SERVICE_ROLE|service_role/i.test(read(f)), `${f} mentions the service-role key`)
  assert.ok(!/SERVICE_ROLE/.test(read("api/config.js")), "api/config.js must not read the service-role key")
})

test("admin pages use no inline scripts (CSP script-src 'self')", () => {
  assert.doesNotMatch(read("admin-app.html"), /<script(?![^>]*\bsrc=)[^>]*>/)
  assert.doesNotMatch(read("admin-assets/admin.js"), /\.innerHTML\s*=\s*[^;]*\bon(click|error|load)=/i)
})

test("migration enables RLS on every table it creates and grants nothing to anon on private tables", () => {
  const sql = read("supabase/migrations/0001_admin_schema.sql")
  const created = [...sql.matchAll(/create table if not exists public\.(\w+)/g)].map((m) => m[1])
  assert.ok(created.length >= 12, "expected all admin tables")
  for (const t of created) assert.ok(new RegExp(`'${t}'`).test(sql) || new RegExp(`public\\.${t} enable row level security`).test(sql), `${t} has no RLS`)
  assert.doesNotMatch(sql, /grant[^;]*\b(contact_messages|membership_applications|volunteer_applications|partnership_enquiries|newsletter_subscribers|event_registrations)\b[^;]*\bto anon/i)
  assert.doesNotMatch(sql, /drop table|truncate/i, "migration must not delete data")
})

test("published content endpoint disables stale CDN caching", async (t) => {
  const old = Object.fromEntries(["SUPABASE_URL", "SUPABASE_ANON_KEY"].map((k) => [k, process.env[k]]))
  t.after(() => {
    for (const [k, v] of Object.entries(old)) v === undefined ? delete process.env[k] : process.env[k] = v
  })
  delete process.env.SUPABASE_URL
  delete process.env.SUPABASE_ANON_KEY
  const handler = require("../api/content.js")
  const result = await new Promise((resolve) => {
    const res = { headers: {}, statusCode: 200, setHeader(k, v) { this.headers[k] = v }, status(c) { this.statusCode = c; return this }, json(body) { resolve({ status: this.statusCode, body, headers: this.headers }) } }
    handler({ method: "GET" }, res)
  })
  assert.equal(result.headers["Cache-Control"], "private, no-store, max-age=0, must-revalidate")
  assert.deepEqual(result.body, { stories: [], blocks: [] })
})

test("/api/listings falls back to listings.json when Supabase is not configured", async () => {
  const keep = { u: process.env.SUPABASE_URL, k: process.env.SUPABASE_ANON_KEY }
  delete process.env.SUPABASE_URL; delete process.env.SUPABASE_ANON_KEY
  const out = await new Promise((resolve) => {
    const res = { statusCode: 200, setHeader() {}, status(c) { this.statusCode = c; return this }, json(d) { resolve(d) } }
    require("../api/listings.js")({ method: "GET" }, res)
  })
  assert.deepEqual(Object.keys(out).sort(), ["events", "opportunities"])
  if (keep.u) process.env.SUPABASE_URL = keep.u
  if (keep.k) process.env.SUPABASE_ANON_KEY = keep.k
})

// ---- destination pages (/tourism-to-africa/<country>) ----------------------------------------------------
const destDir = join(root, "data", "destinations")
const destinations = readdirSync(destDir).filter((f) => f.endsWith(".json") && !f.startsWith("_")).map((f) => f.replace(/\.json$/, ""))

test("every destination has a generated page, listed in the routes", () => {
  assert.ok(destinations.length > 0)
  for (const d of destinations) {
    assert.ok(exists(`tourism-to-africa/${d}.html`), `${d}: run node scripts/build-destinations.mjs`)
    assert.ok(ROUTES.includes(`/tourism-to-africa/${d}`), `${d}: add the route to the test and api/seo.js lists`)
  }
})

test("destination pages: every image has dimensions, only the hero is eager, and sizes are responsive", () => {
  for (const d of destinations) {
    const html = read(`tourism-to-africa/${d}.html`)
    for (const tag of html.match(/<img\b[^>]*>/g) || []) {
      if (/\/images\/brand\//.test(tag)) continue
      assert.match(tag, /\bwidth="\d+"/, `${d}: image needs width to prevent layout shift`)
      assert.match(tag, /\bheight="\d+"/, `${d}: image needs height to prevent layout shift`)
      assert.match(tag, /\bsrcset="[^"]+"/, `${d}: image needs a responsive srcset`)
      if (!/class="hero-img"/.test(tag)) assert.match(tag, /\bloading="lazy"/, `${d}: only the hero image may load eagerly`)
    }
    assert.equal((html.match(/class="hero-img"/g) || []).length, 1, `${d}: exactly one hero image`)
  }
})

test("destination pages: enquiry form has every required field and posts to the real endpoint", () => {
  for (const d of destinations) {
    const html = read(`tourism-to-africa/${d}.html`)
    for (const name of ["name", "email", "country", "date_from", "date_to", "adults", "children", "destinations", "experiences", "budget", "details", "consent"]) {
      assert.match(html, new RegExp(`name="${name}"`), `${d}: form field ${name}`)
    }
    assert.match(html, /<input[^>]+name="consent"[^>]+required/, `${d}: consent must be required`)
    assert.doesNotMatch(html, /name="consent"[^>]*checked/, `${d}: consent must start unchecked`)
    assert.match(html, /href="\/privacy"/, `${d}: consent links to the privacy notice`)
    const js = html.match(/<script defer src="(\/assets\/destination-[a-f0-9]+\.js)"/)
    assert.ok(js && exists(js[1]), `${d}: page script exists`)
    const src = read(js[1])
    assert.match(src, /fetch\('\/api\/forms'/, `${d}: form must post to /api/forms`)
    assert.doesNotMatch(src, /name=website|set\('website'/, `${d}: no website honeypot (mobile autofill)`)
  }
})

test("destination pages: no partner names, prices or guarantees in public copy; only first-party scripts", () => {
  for (const d of destinations) {
    const html = read(`tourism-to-africa/${d}.html`)
    const publicCopy = html.replace(/<form[\s\S]*?<\/form>/, "").replace(/<script[\s\S]*?<\/script>/g, "")
    assert.doesNotMatch(publicCopy, /[€$£]\s?\d|\bUSD\b|\bper night\b|\bfrom \d/i, `${d}: no prices outside the optional budget field`)
    assert.doesNotMatch(publicCopy, /guaranteed sightings?|guarantee[sd]? (to see|wildlife|migration)/i, `${d}: no wildlife guarantees`)
    for (const m of html.matchAll(/<script[^>]+src="([^"]+)"/g)) assert.ok(m[1].startsWith("/"), `${d}: external script ${m[1]}`)
  }
})

test("destination assets are content-hashed and no stale copies remain", () => {
  for (const ext of ["css", "js"]) {
    const files = readdirSync(join(root, "assets")).filter((f) => f.startsWith("destination-") && f.endsWith(`.${ext}`))
    assert.equal(files.length, 1, `exactly one current destination .${ext}: ${files.join(", ")}`)
  }
})

test("Tourism to Africa hub is a generated static page with five photo strands and no status badges on live guides", () => {
  const h = read("tourism-to-africa.html")
  assert.equal((h.match(/<h1[ >]/g) || []).length, 1)
  assert.equal((h.match(/<link rel="canonical"/g) || []).length, 1)
  assert.match(h, /<link rel="canonical" href="https:\/\/[^"]+\/tourism-to-africa"/)
  assert.ok(!h.includes("Kenya live"), "the Kenya live badges were removed")
  for (const t of ["Five strands of Tourism to Africa", "Country guides and cultural features", "Heritage, food and traditional cuisine", "Music, arts and landscapes", "Local experiences", "Travel partnerships", "Start with Kenya", "Official tourism information", "Can I book a trip through HomeAFar?"]) assert.ok(h.includes(t), `missing: ${t}`)
  assert.equal((h.match(/class="hub-card"/g) || []).length, 5)
  assert.match(h, /href="\/tourism-to-africa\/kenya"/)
  assert.match(h, /href="\/tourism-to-africa\/kenya#enquire"/)
  for (const img of h.match(/<img\b[^>]*>/g)) {
    if (/\/images\/brand\//.test(img)) continue
    assert.match(img, /alt="[^"]{8,}"/, `photo without meaningful alt: ${img.slice(0, 80)}`)
    assert.match(img, /width="\d+" height="\d+"/, `photo without dimensions: ${img.slice(0, 80)}`)
    for (const m of img.matchAll(/\/images\/[^"\s,]+\.webp/g)) assert.ok(exists(m[0]), `missing image file ${m[0]}`)
  }
  const bundle = read("assets/index-cms8-20261201.js")
  assert.match(bundle, /path:"\/tourism-to-africa",element:u\.jsx\(Kx,\{\}\)/, "client-side links must load the static hub page")
})
