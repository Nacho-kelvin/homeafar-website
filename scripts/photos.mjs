// Turns original photographs into the responsive WebP sets the destination pages use.
//
//   photo-sources/<country>/<sector>/<photo-id>.jpg   (originals, not deployed)
//        |
//        v
//   images/destinations/<country>/<sector>/<photo-id>-480|800|1200|1600.webp
//   images/destinations/<country>/manifest.json       (sizes, so pages never shift layout)
//
// Usage (sharp is only needed while running this, so it is NOT a project dependency):
//   npm install --no-save sharp
//   node scripts/photos.mjs kenya          # one country
//   node scripts/photos.mjs                # every country in photo-sources/
//   node scripts/photos.mjs kenya --build  # also regenerate the destination pages
//
// Folders starting with "_" (for example _unassigned) are ignored.
// The <photo-id> (file name without extension) is what data/destinations/<country>.json refers to.

import { readdirSync, statSync, mkdirSync, writeFileSync, existsSync } from 'node:fs'
import { join, extname, basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

let sharp
try {
  sharp = (await import('sharp')).default
} catch {
  console.error('sharp is not installed. Run: npm install --no-save sharp')
  process.exit(1)
}

const root = fileURLToPath(new URL('..', import.meta.url))
const WIDTHS = [480, 800, 1200, 1600]
const QUALITY = 72
const EXT = new Set(['.jpg', '.jpeg', '.png', '.webp'])
const args = process.argv.slice(2)
const countries = args.filter((a) => !a.startsWith('--'))
const sourceRoot = join(root, 'photo-sources')
const todo = countries.length ? countries : readdirSync(sourceRoot).filter((n) => statSync(join(sourceRoot, n)).isDirectory())

for (const country of todo) {
  const src = join(sourceRoot, country)
  if (!existsSync(src)) { console.error(`No folder photo-sources/${country}`); process.exit(1) }
  const outRoot = join(root, 'images', 'destinations', country)
  const manifest = {}
  for (const sector of readdirSync(src).sort()) {
    if (sector.startsWith('_') || !statSync(join(src, sector)).isDirectory()) continue
    for (const file of readdirSync(join(src, sector)).sort()) {
      if (!EXT.has(extname(file).toLowerCase())) continue
      const id = basename(file, extname(file)).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
      const outDir = join(outRoot, sector)
      mkdirSync(outDir, { recursive: true })
      const input = sharp(join(src, sector, file), { failOn: 'none' }).rotate() // honour camera orientation
      const meta = await input.metadata()
      const [w0, h0] = meta.orientation && meta.orientation >= 5 ? [meta.height, meta.width] : [meta.width, meta.height]
      const widths = WIDTHS.filter((w) => w <= w0)
      if (!widths.length) widths.push(w0)
      for (const w of widths) {
        await input.clone().resize({ width: w, withoutEnlargement: true }).webp({ quality: QUALITY, effort: 5 }).toFile(join(outDir, `${id}-${w}.webp`))
      }
      manifest[id] = { sector, widths, width: w0, height: h0 }
      console.log(`${country}/${sector}/${id}: ${widths.join(', ')}`)
    }
  }
  writeFileSync(join(outRoot, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
}

if (args.includes('--build')) {
  const r = spawnSync(process.execPath, [join(root, 'scripts', 'build-destinations.mjs')], { stdio: 'inherit' })
  process.exit(r.status ?? 0)
}
