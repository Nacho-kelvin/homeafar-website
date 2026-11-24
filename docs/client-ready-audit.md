# HomeAFar production readiness audit

Reviewed: 21 November 2026  
Production URL: https://homeafar-website-khaki.vercel.app  
Latest production deployment: dpl_4TGz1UCRxywWfqLnTA8JRvgaVAY1 (READY)

## Current status

The public site and admin dashboard load. The admin section deep links now work on direct navigation and refresh. The latest package passes all 29 local checks. Resend is configured in production and accepted a test email. A verified custom sending domain is still needed for normal newsletter delivery beyond Resend's test sender.

## Checks completed

- `npm.cmd test`: 29 passed, 0 failed.
- Production browser sweep: all 14 public content routes returned HTTP 200 at 320, 390, 768 and 1440 CSS pixels (56 route/viewport combinations). Each had one `<main>` and one `<h1>`, no horizontal overflow and no broken images detected.
- Mobile navigation at 390px opened with `aria-expanded="true"`, showed all 12 links and did not overflow.
- `/admin/login` loads with `X-Robots-Tag: noindex, nofollow` and `Cache-Control: no-store`.
- The authenticated admin session displayed the account as Super Admin. The Stories admin page loads directly and currently shows no stories.
- A labeled temporary contact-form submission succeeded in production, appeared in the admin Messages inbox with its consent value, and opened correctly. The temporary message was deleted; the dashboard returned to zero messages.
- Admin Stories create, edit, and delete were exercised with a temporary unpublished draft. All three actions succeeded and the draft was deleted without publishing it.
- All 11 admin section URLs return the admin application on direct navigation. This fixes the 404 that previously appeared when opening or refreshing a section URL.
- The published content API now disables caching. After purging Vercel CDN cache, `vercel curl /api/content?type=stories` returned an empty stories list; the earlier "React CMS check" item was a stale cached response, not a current row in the admin list.
- `/sitemap.xml` and `/robots.txt` return HTTP 200. Unknown public routes show the designed 404 page. Form validation rejects unsupported methods and malformed submissions.
- The owner confirmed the admin password reset and password setup. Admin login, the message inbox, and story draft editing were verified in the authenticated production session.

## Remaining launch steps

1. **Finish email delivery setup.** `RESEND_API_KEY`, `NEWSLETTER_UNSUBSCRIBE_SECRET`, and `SITE_URL` are configured in production, and Resend accepted a test email. Verify a custom sending domain, then set `FORM_FROM_EMAIL` and `NEWSLETTER_FROM_EMAIL` to addresses on that domain. Submit a real test form, confirm that the message reaches `homeafar26@gmail.com`, then test a small newsletter campaign and its unsubscribe link.
2. **Connect the custom domain.** Vercel currently has no custom domain attached. Add it in Vercel, apply the DNS records Vercel provides, and wait for SSL.
3. **Update domain-dependent settings.** Run `npm run set-site-url -- https://YOUR-DOMAIN` and redeploy so canonical links and sitemap URLs use the real domain. In Supabase Auth URL Configuration, set the Site URL and add `https://YOUR-DOMAIN/admin/reset` to Redirect URLs.
4. **Check the other admin modules as their workflows are finalized.** Messages and Stories were verified end to end. Events, opportunities, site content, newsletter sending, membership, volunteer, partnership, and registration workflows were not each exercised with production writes.

## Admin sign-in

Open https://homeafar-website-khaki.vercel.app/admin/login and sign in with the admin email and the password already set by the owner. After domain connection, use `https://YOUR-DOMAIN/admin/login`. Keep the password private. If reset links fail after domain connection, check the Supabase URL Configuration above.

## Limits

- This package contains prerendered HTML and compiled assets, not the original React source/build pipeline. Deep content or layout changes should be made in the original source project and rebuilt.
- Production newsletter delivery is not fully verified because a custom Resend sender domain is not configured. Resend accepted the onboarding test email; the live campaign path still needs a consented subscriber and a verified sender.
- The custom domain and DNS/SSL are not configured yet.
- Production Lighthouse/PageSpeed scores and create/edit/delete smoke tests for every admin module were not part of this audit.
