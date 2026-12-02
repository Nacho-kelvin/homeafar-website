# HomeAFar website

Website for HomeAFar, an African-founded community and impact initiative connecting Africans across
borders, starting from Romania and Eastern Europe. Delivered by Nechtech Solutions.

## What is in this package

A ready-to-deploy static website: prerendered HTML pages, the site's JavaScript and CSS, optimised photos,
and Vercel serverless functions for form submissions, public listings and SEO. The optional admin dashboard
uses Supabase Auth and a Supabase database. There is no build step for the main pages; the Kenya page is regenerated with `node scripts/build-destinations.mjs`.

| Path | What it is |
| --- | --- |
| `*.html`, `tourism-to-africa/` | The pages (Home, About, Safe Landing, Tourism, Protection & Justice, Women's Health, Events, Stories, Beyond the Borders, Opportunities, Get Involved, Contact, Privacy, 404) and the Kenya destination page |
| `data/destinations/kenya.json`, `scripts/build-destinations.mjs`, `site-src/destinations/` | Source of the one Kenya page (`/tourism-to-africa/kenya`). Edit the JSON, CSS or JS, then run `node scripts/build-destinations.mjs kenya`. `/beyond-the-borders/kenya` was merged into it and redirects permanently (see `vercel.json`) |
| `assets/index-fast5.css` | The site stylesheet (colours, typography, layout, responsive rules) |
| `assets/*.js`, fonts | Compiled site code and self-hosted fonts |
| `images/` | Photos as WebP, four widths each (480, 800, 1200, 1600 px) |
| `api/forms.js` | Form email endpoint |
| `listings.json` | Events and opportunities data (currently empty) |
| `vercel.json` | Hosting rules: clean URLs, redirects, security headers, caching |
| `api/seo.js` | Generates `/sitemap.xml` and `/robots.txt` for whichever domain serves the site |
| `scripts/`, `dev-server.mjs` | Local preview server, tests and the site-address tool |

Page text and components are compiled into the JavaScript files and the prerendered HTML. Changing wording
or layout in depth needs the original React source project; styling can be changed in `assets/index-fast5.css`.

Page heroes: on phones (up to 699px) every page hero is the same full-width photo at 80svh (clamped 520 to 820px) with the breadcrumb, badge, title and intro over a dark gradient. Look for "Phone hero patterns" in the stylesheet; the focal point of each photo on phones is set there as `.hero .hero-img[src*="name"]{object-position:...}`.

## Requirements

Node.js 18 or newer. No `npm install` is needed: the project has no dependencies.

## Preview locally

\`\`\`bash
npm run dev          # http://localhost:3000   (PORT=4000 npm run dev to change the port)
\`\`\`

The local server mirrors production: clean URLs, the 404 page, `/api/listings`, and the form endpoint
`/__forms.html`. To send real email or save submissions while testing, copy `.env.example` to `.env`, fill
in the values and start with them loaded, for example `node --env-file=.env dev-server.mjs` (Node 20.6+).
Without `RESEND_API_KEY` or a configured Supabase database, the form endpoint returns an error.

## Test

\`\`\`bash
npm test
\`\`\`

Runs dependency-free checks: every route has its HTML file; every page has a title, description,
canonical link, social tags, language and one `<h1>`; every image has `alt`; all local links, scripts,
styles and images resolve; every photo the app registers exists at every width; CSS `url()` references
resolve; the generated sitemap and `robots.txt` are consistent; JSON files and JSON-LD parse; Vercel rewrites point
at real files; no secrets are committed; the admin app is routed and protected from indexing; security headers are configured; and the form API
behaves correctly (validation, honeypot, missing key, provider failure and timeout, cross-site posts) against a stubbed
Resend.

There is no `npm run build`. Re-run `node scripts/build-destinations.mjs` after changing the Kenya data, photos or styles.

## Deploy to Vercel

1. Push the project to a Git repository and import it in Vercel.
2. Framework preset: **Other**. Leave Build Command and Output Directory empty. The project root is served as-is.
3. Add the environment variables below in *Project > Settings > Environment Variables*, then redeploy.
4. `vercel.json` already sets clean URLs, form/listings and admin rewrites, admin no-index headers, security
   headers and long-term caching for `/assets` and `/images`.

### Environment variables

| Name | Required | Purpose |
| --- | --- | --- |
| `RESEND_API_KEY` | recommended | Resend API key for email notifications. Without it, submissions can still be saved if Supabase is configured. |
| `FORM_TO_EMAIL` | no | Inbox that receives submissions. Defaults to `homeafar26@gmail.com`. |
| `FORM_FROM_EMAIL` | no | Sender, on a domain verified in Resend. |
| `SUPABASE_URL` | admin | Supabase project URL. |
| `SUPABASE_ANON_KEY` | admin | Public Supabase key used by the admin app and listings API. |
| `SUPABASE_SERVICE_ROLE_KEY` | admin/forms | Secret server-side key used to save form submissions. Never expose it in browser code. |
| `NEWSLETTER_FROM_EMAIL` | newsletter | Optional sender for newsletter campaigns, on a domain verified in Resend. Falls back to `FORM_FROM_EMAIL`, then Resend's test sender. |
| `NEWSLETTER_UNSUBSCRIBE_SECRET` | newsletter | Secret of at least 32 characters used to sign unsubscribe links. |
| `SITE_URL` | newsletter/SEO | Public HTTPS site URL used in unsubscribe links and SEO output. |

Until a domain is verified in Resend, the default sender (`onboarding@resend.dev`) only delivers to the
email address that owns the Resend account. Verify the real domain and set `FORM_FROM_EMAIL` before launch.

## Production domain: homeafar.org

The production site is hosted on Vercel. Domain attachment is managed in the Vercel project dashboard, not in
`vercel.json` or a `CNAME` file. Add both `homeafar.org` and `www.homeafar.org` in Vercel **Project > Settings >
Domains** and set `www.homeafar.org` as the primary domain. Vercel currently redirects the apex to `www`.

The public DNS records currently resolving at Porkbun are:

| Type | Host | Answer |
| --- | --- | --- |
| A | `@` | `216.198.79.1` |
| CNAME | `www` | `87180d7db1f4206c.vercel-dns-017.com` |

These are the values currently published by DNS; Vercel can assign project-specific targets. Check Vercel **Project > Settings > Domains** for the authoritative values before making changes. Keep Porkbun's nameservers and any MX/TXT records used for email or verification. Remove only conflicting website records for `@` or `www` (such as parking A/AAAA records or a `www` CNAME pointing elsewhere). There is no apex AAAA record in the currently published DNS.

Static canonical, Open Graph and JSON-LD URLs use the primary production domain. To regenerate them for this domain
or switch to a different primary domain, run:

```bash
npm run set-site-url -- https://www.homeafar.org
npm test
```

## Before launch

1. **Check the custom domain** in Vercel **Project > Settings > Domains**, then run `npm test`.
2. **Verify email sending.** Add `RESEND_API_KEY`, verify the sending domain in Resend and set `FORM_FROM_EMAIL`,
   then submit each form once on the live site and confirm the email arrives.
3. **Enable newsletter campaigns.** Add `RESEND_API_KEY`, optionally set `NEWSLETTER_FROM_EMAIL`, and confirm that
   `SITE_URL` is the public HTTPS URL. The unsubscribe secret is already configured in Vercel.
   Send a small test campaign to consented subscribers and verify both delivery and the unsubscribe link.
4. Open the live site on a real phone and check the menu and forms.

## Notes

- `/admin` serves the Supabase-backed dashboard; sign in at `/admin/login`. Create its first admin in Supabase Auth and bootstrap the `super_admin` profile as described in `docs/ADMIN_SETUP.md`.
- The form endpoint uses a honeypot field and rejects cross-site browser posts (Origin must match the host). It has no rate limiting; add one if spam appears.
- `vercel.json` sets a Content-Security-Policy (self-hosted scripts, styles, fonts and images only), `X-Frame-Options: DENY` and a Permissions-Policy. If you add a third-party script, font or embed, extend the CSP.
- **Editing assets:** files in `/assets` are cached for a year (`immutable`). After changing any CSS or JS, give the file a new hash in its name and update every reference (HTML pages and the chunks that import it), otherwise returning visitors keep the old file.

## Responsive layout notes

Phone layouts (up to 699px) are defined in `assets/index-fast5.css`; tablet and desktop use the overlay hero and
are unchanged.

- **Home hero** (`.hero-full`): photo behind the text, sized to fill the screen below the sticky header
  (`100svh - header`), with the text anchored high so the silhouettes in the photo stay visible.
- **Inner-page intro** (`.hero`): a compact photo band (`clamp(190px, 52vw, 280px)`), then the brown text panel.
  The round icon badge sits on the seam between the two. The block is defined once, in the
  "Phone hero patterns" section at the end of the stylesheet.
- **Cropping**: each photo's focal point is set per page by `--pos-m` on the `<img>`; the Events photo has an
  extra rule in the same section.
- **Photo sizes**: the HTML `<picture>` and `srcset` declarations let the browser select an image for the
  viewport and device pixel ratio. Below-the-fold photos are lazy-loaded; hero images remain high priority.
  Avoid scripts that rewrite `src`, `srcset` or `<source>` after page load; they override the browser's responsive image selection.
- **Fonts and motion**: only the regular Latin display/body faces are preloaded; italic styles load if used.
  Decorative continuous animations are stopped on phones, while the full reduced-motion preference remains supported.
- **Section rhythm**: `--sec` is the vertical padding of every section (44px on small phones, growing to 100px
  on desktop). The first section after an intro uses a smaller top padding.
- **No sideways scroll**: full-width colour bands use `100vw`, so `main` has `overflow-x: clip`. Do not put
  `overflow-x: hidden` on `<body>`: it breaks the sticky header.
- The live site was recently checked at 320, 390, 768 and 1440px across all 14 public content routes. See
  `docs/client-ready-audit.md` for current status and remaining launch items.

## Destination pages (Kenya now, other countries later)

`/tourism-to-africa/<country>` pages are generated, not hand-written:

- Content: `data/destinations/<country>.json` (shared enquiry wording and country list: `_shared.json`).
- Look and behaviour: `site-src/destinations/destination.css` and `destination.js`.
- Photos: put originals in `photo-sources/<country>/<sector>/<name>.jpg`, then run
  `npm install --no-save sharp` and `node scripts/photos.mjs <country> --build`. That writes the WebP sizes to
  `images/destinations/<country>/<sector>/` and rebuilds the page. A photo named after a place (for example
  `maasai-mara.jpg` in `wildlife-safari/`) appears on that place's card automatically; a missing photo shows a
  brand-coloured panel, never a broken image. `photo-sources/` is not committed or deployed.
- Rebuild only the pages: `node scripts/build-destinations.mjs`. Commit the regenerated HTML and `assets/destination-*`.
- New country: copy `kenya.json` to `<country>.json`, edit it, add the route to `api/seo.js`, `dev-server.mjs` and
  `scripts/check.test.mjs`, add photos, build.
- Enquiries use the existing `/api/forms` endpoint (kind `contact`, category "<Country> travel enquiry").

## Photo credits

- Tourism, Kenya and homepage tourism photo (zebras on the savanna): Ron Dauphin, via Unsplash
  (free to use under the Unsplash licence; credit is appreciated but not required).
- Nairobi skyline (Kenya profile): supplied photo, file name `tedd_-m-Aj0e0VEnkns-unsplash`, so credited to
  "Tedd M" via Unsplash. Please confirm the photographer name before launch.

- Kenya destination page (`/tourism-to-africa/kenya`), all via Unsplash: Fre Sonneveld (hero sunset),
  Julie Wolpers (giraffes), Bibhash Polygon Cafe Banerjee (flamingos, hippos, pelicans), Mary Anne Kimani (beach),
  Stanislav Lvovsky and Harshil Gudka (dhows), Photos by Beks (market), Joecalih (city skyline), Selin Karahan
  (sunset plains), Mona Jain (coffee beans). Photographer names come from the file names; please confirm them, and
  that each photo really shows what its caption says, before launch.


## Admin dashboard

`/admin` is a secure content dashboard (Supabase Auth + Row Level Security). Setup, environment variables,
security notes and known limits: see **docs/ADMIN_SETUP.md**. Database: `supabase/migrations/`.
