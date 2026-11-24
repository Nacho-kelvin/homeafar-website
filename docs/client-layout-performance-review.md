# HomeAFar layout, performance and code handoff review

**Reviewed:** 16 November 2026  
**Pages checked:** all 14 local content routes at phone and desktop widths, plus the live homepage (`https://home-a-far.vercel.app/`)

## Summary

- The local homepage layout stayed within the page viewport at 320, 360, 375, 390, 414, 430, 768, 1280 and 1440 CSS pixels. The mobile menu and desktop navigation render at their respective breakpoints. Full-bleed photo sections extend beyond their content column by design; the page itself does not gain horizontal scrolling.
- A phone-sized check at 390 × 844 found no horizontal scrolling. The menu opened on live and local, exposed all 12 links, and closed again. At 320 × 568 the last menu link remained visible and the page still had no horizontal scrolling. The live hero and visible homepage images finished loading after the initial wait.
- The 14 local content routes were checked at 390 px and 1440 px widths: each had one main heading, no page-level horizontal overflow, no obvious placeholder copy, and no failed images among those that had finished loading. Section top padding is consistent at 72 px on phone layouts and 120 px on desktop layouts (privacy page uses its smaller document-page spacing).
- The local browser sample was quick: about 49 ms to first byte, 156 ms to DOM content loaded, and 398 ms to the load event. It transferred about 316 KB in that sample.
- The live browser sample was much slower and varied between runs: the first sample showed about 9.4 s to first byte and 37.3 s to the load event; a repeat showed about 2.5 s and 7.7 s. The first run recorded about 722 KB across 31 resources, including about 495 KB of images. These are browser observations, not a controlled Lighthouse/PageSpeed result. Network, cache and the shared browser environment affect them, so repeat with PageSpeed Insights or Lighthouse from the target audience’s region before promising a score.
- The live homepage does not match the local homepage: live still displays the three named picnic quotations, while local displays the invitation to share reflections with permission. Publish the reviewed local version after confirming the content and deployment target.

## Layout checks

The 14 local routes had no page-level horizontal overflow at 390 px or 1440 px. Main content uses a consistent section rhythm (72 px top padding on phone layouts, 120 px on desktop layouts), while full-bleed photo treatments extend beyond the content column intentionally. The mobile menu opened and closed with the expected expanded state and all links were reachable, including at 320 × 568. These checks do not certify every device/browser combination.

## Load and asset notes

- The local result is a single browser run on the local preview, so it is useful for catching rendering regressions but is not comparable to the live run as a network benchmark.
- The live first run spent most of its time waiting on the network and downloading images. A cold and warm run from a normal browser and target region should be compared before choosing image or hosting changes.
- The shipped JavaScript and stylesheet are compiled assets. In the current homepage, the main JavaScript asset is about 238 KB before compression and the stylesheet about 81 KB before compression. The browser transferred about 79 KB for the main script and 20 KB for the stylesheet on the live sample.
- The client bundle schedules imports for every route after the page becomes idle. This can make later navigation feel faster, but it also downloads code for pages the visitor may never open. Review this behavior against the intended mobile-data budget using a throttled Lighthouse run.
- Photos use WebP responsive variants and non-hero images are lazy-loaded. Keep the hero image high priority and retain intrinsic dimensions/alt text when making changes.

## Code handoff

This package is a deployable static build, not the editable source project. It contains prerendered HTML, hashed/minified JavaScript and CSS, and no React component source, dependency manifest for a build, or build command. The README also documents that substantial layout/content edits require the original React source project.

For a clean code handoff, request the original source repository from the developer/client, including the React components, styles, lockfile, build scripts and deployment configuration. Do not present the minified bundle as maintainable source. Small fixes can be made to the static files, but hashed assets are cached as immutable; a deploy needs consistent filenames/references (or a rebuild from source).

## Recommended next steps

1. Confirm the local testimonial/consent copy is approved, then deploy it and verify the live homepage matches.
2. Run PageSpeed Insights or Lighthouse on the deployed site, once on mobile and once on desktop, from the audience’s region. Save the report and record LCP, CLS, INP, TTFB, and total transfer size.
3. With the original source available, review idle preloading, run the production build, and retest the full route set at common phone, tablet and desktop widths.
4. Give the client the source repository plus a reproducible build/deploy README; keep the static package as the deployment output.

## Final browser and code audit

**Rechecked:** 16 November 2026

- `npm test` passes all 26 checks (0 failures), including routes and metadata, image and asset paths, JSON-LD, Vercel rewrites, security headers, form API behavior, and admin isolation.
- All 14 local content routes returned HTTP 200 at both 375 px and 1440 px browser widths. Every route had one `<main>` and one `<h1>`, no document-level horizontal overflow, and no broken images. At the phone-width run, the pages also had no missing image `alt` attributes, unresolved in-page anchors, or unlabeled icon-only buttons. A made-up route returned the intended 404 page.
- No client-side page errors or failed network requests occurred while navigating the route set. A preload warning appeared for `follow-that-dream-1200.webp` on the homepage; it did not break rendering, but should be checked in the source project because an unused preload can waste bandwidth.
- The live homepage still displays three named first-person picnic quotations. The local version instead invites visitors to contribute reflections with permission. The local version is not deployed to the live site; review this content difference before moving to the client’s other Vercel project.
- The checks are browser and repository checks, not a controlled Lighthouse or real-device test. Performance numbers above remain observational. Form delivery to the client’s email provider was not exercised with a real submission.
