// Set the pages' social/SEO tags to the site's primary domain.
//
//   npm run set-site-url -- https://www.example.org
//
// /sitemap.xml and /robots.txt are generated for whichever domain serves them.
// Safe to re-run, and it can also switch from one domain to another.
import { readFileSync, writeFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("..", import.meta.url))
const target = (process.argv[2] || "").replace(/\/+$/, "")
if (!/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}$/i.test(target)) {
  console.error("Usage: npm run set-site-url -- https://your-domain.com   (https, no path)")
  process.exit(1)
}

const pages = [
  ...readdirSync(root).filter((n) => n.endsWith(".html")),
  ...readdirSync(join(root, "beyond-the-borders")).map((n) => join("beyond-the-borders", n)),
].filter((n) => n.endsWith(".html"))

const attr = /((?:rel="canonical" href|property="og:url" content|property="og:image" content|name="twitter:image" content)=")(?:https?:\/\/[^/"]+)?(\/[^"]*)"/g
const ld = /("(?:url|logo)":")(?:https?:\/\/[^/"]+)?(\/[^"]*)"/g
let changed = 0
for (const rel of pages) {
  const before = readFileSync(join(root, rel), "utf8")
  const after = before.replace(attr, (_, a, p) => `${a}${target}${p}"`).replace(ld, (_, a, p) => `${a}${target}${p}"`)
  if (after !== before) {
    writeFileSync(join(root, rel), after)
    changed++
  }
}
console.log(`Public address set to ${target} in ${changed} pages. Run "npm test" to verify.`)
