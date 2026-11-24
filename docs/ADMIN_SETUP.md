# HomeAFar admin dashboard: setup, security and deployment

The admin lives at **/admin** (sign in at **/admin/login**). It is a separate app that ships inside this
project (`admin-app.html` + `admin-assets/`), so the public website is untouched.

## What it does

| Section | What admins can do |
|---|---|
| Dashboard | Live counts from Supabase, latest messages, application status bars, recent activity, quick actions, message search |
| Messages | Search by name/email/subject, filter by date/read/status, mark read/unread, pending/resolved, notes, reply by email, delete (with confirmation) |
| Membership / Volunteers / Partnerships | Review, approve/reject (or accept/decline), internal notes, search/filter |
| Events | Create, edit, delete, upload image, publish/unpublish. Published events appear on the public Events page without a deploy |
| Registrations | See event registrations (filter per event), update status |
| Stories | Create, edit, delete, featured image, publication date, preview, publish/unpublish. Published stories appear on the public Stories page without a deploy. |
| Opportunities | Same; appear on the public Opportunities page without a deploy |
| Site content | Homepage, featured, announcements and updates blocks. Published blocks appear on the public homepage without a deploy. |
| Newsletter | Search, filter, unsubscribe/resubscribe, delete, CSV export, and consented campaign sending |
| Activity log | Who changed what and when. Read-only |

Roles: **super_admin** (everything), **admin** (everything except managing admin accounts), **editor** (events, stories, opportunities, site content only).

## 1. Database (Supabase)

1. **Inspect first.** In Supabase > Table Editor, check whether any of these already exist: `profiles`, `contact_messages`,
   `membership_applications`, `volunteer_applications`, `partnership_enquiries`, `newsletter_subscribers`, `events`,
   `event_registrations`, `stories`, `opportunities`, `site_content`, `admin_activity_logs`.
   The migration uses `create table if not exists` and never drops or truncates anything, so existing tables and rows are kept.
   If an existing table has different column names, **do not run the migration yet**: compare columns against
   `supabase/migrations/0001_admin_schema.sql` and adjust either side.
2. Run `supabase/migrations/0001_admin_schema.sql` in **SQL Editor** (or `supabase db push`). It is safe to run twice.
3. **First admin** (there is no public sign-up): Authentication > Users > *Add user* > *Create new user* (tick *Auto Confirm*),
   then edit the email in `supabase/bootstrap_first_admin.sql` and run it. Add others the same way with role `admin` or `editor`.
   To revoke access: `update public.profiles set is_active = false where email = '...';`
4. **Auth settings** (Authentication > URL Configuration): set *Site URL* to your live domain and add
   `https://YOUR-DOMAIN/admin/reset` to *Redirect URLs*, otherwise password-reset links will not work.
   Turn **off** "Allow new users to sign up" (Authentication > Providers > Email), so nobody can self-register.
5. Storage: the migration creates a public-read `media` bucket (5 MB, JPG/PNG/WebP/GIF only; SVG excluded on purpose). Only staff can upload.

## 2. Environment variables (Vercel > Settings > Environment Variables)

| Variable | Secret? | Purpose |
|---|---|---|
| `SUPABASE_URL` | no | Project URL |
| `SUPABASE_ANON_KEY` | no (public by design) | Used by the admin app and public listings; Row Level Security protects the data |
| `SUPABASE_SERVICE_ROLE_KEY` | **YES, server only** | Used only by `api/forms.js` to save form submissions. Never in client code, never in git |
| `RESEND_API_KEY`, `FORM_FROM_EMAIL`, `FORM_TO_EMAIL` | key is secret | Email notifications (already used by the site) |
| `NEWSLETTER_FROM_EMAIL`, `NEWSLETTER_UNSUBSCRIBE_SECRET`, `SITE_URL` | newsletter configuration | The unsubscribe secret and `SITE_URL` are required for campaigns. Set `NEWSLETTER_FROM_EMAIL` to an address on a verified Resend domain for production delivery; the code falls back to Resend's test sender while onboarding. The secret must be at least 32 characters and `SITE_URL` must be the public HTTPS URL. |

After adding variables, **redeploy**. If the Supabase variables are missing, the public site keeps working exactly as before
(forms email only; listings come from `listings.json`) and `/admin` shows a "needs configuration" message.

## 3. Deploy

Push the project to the repo connected to Vercel (or `vercel --prod`). No build step. `vercel.json` already contains the
`/admin` rewrites, `noindex` + `no-store` headers for the admin, and a Content-Security-Policy that allows `https://*.supabase.co`
for API calls and images. If you use a custom Supabase domain, add it to `connect-src` and `img-src` in `vercel.json`.

## Security design

- Every table has **Row Level Security**. Admin checks run in Postgres (`is_admin()`, `is_staff()`), so hiding menus in the browser is not the protection.
- Visitors cannot read or write private tables. Form submissions arrive through `/api/forms` (server-side validation, honeypot,
  same-origin check) and are inserted with the service-role key, which exists only as a Vercel server variable.
- Only a super admin can create/change admin accounts. Editors cannot read messages, applications or subscribers.
- The audit log is written by database triggers; no browser role can insert, edit or delete it. It records who/what/when and which
  of status/published/role/active changed, not personal data.
- Strict CSP (`script-src 'self'`), all output HTML-escaped, URLs validated (`http(s)` only), CSV export neutralises spreadsheet formulas.
- Password reset gives the same response whether or not the email exists. Login errors are generic.
- Database constraints enforce lengths, email format, slug format, date order, `https` images.

## Known limits (please read)

- Published stories and homepage/site-content blocks are fetched from `/api/content` and rendered on the public pages without a deploy.
  If Supabase is unavailable or has no published content, the existing page content remains visible.
- Events and opportunities also go live automatically because the site reads `/api/listings`.
- Event registration status and the "registration open" flag are stored, but the compiled site decides whether to show a registration button.
- Deleting an event/story does not delete its uploaded image file from storage.
- No rate limiting on public forms beyond the honeypot. Consider Vercel's firewall rate limits.
- Campaign sending is limited to 500 currently subscribed records with `consent = true` per request. Test with a small audience first and keep the unsubscribe link in every campaign.

## Testing

- `npm test` runs the site checks plus admin checks (routing, no service key in browser files, RLS present, listings fallback).
- `qa/` contains the browser test used during development: `node qa/mock-supabase.mjs` (in-memory Supabase stand-in), then run the dev
  server with `SUPABASE_URL=http://127.0.0.1:54321 SUPABASE_ANON_KEY=anon-test-key SUPABASE_SERVICE_ROLE_KEY=service-test-key PORT=3100 node dev-server.mjs`
  and `python3 qa/e2e.py` (needs `pip install playwright && playwright install chromium`).
