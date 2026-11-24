// Minimal in-memory stand-in for Supabase (Auth + PostgREST + Storage) used only for QA.
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
const ANON = 'anon-test-key', SERVICE = 'service-test-key'
const users = {
  'admin@x.org': { id: 'a1', email: 'admin@x.org', password: 'correct horse battery', role: 'admin', full_name: 'Amina Admin' },
  'editor@x.org': { id: 'e1', email: 'editor@x.org', password: 'correct horse battery', role: 'editor', full_name: 'Eli Editor' },
  'nobody@x.org': { id: 'n1', email: 'nobody@x.org', password: 'correct horse battery', role: null },
}
const tokens = new Map()
const now = () => new Date().toISOString()
const T = {
  contact_messages: [], membership_applications: [], volunteer_applications: [], partnership_enquiries: [],
  newsletter_subscribers: [], events: [], event_registrations: [], stories: [], opportunities: [], site_content: [],
  admin_activity_logs: [], profiles: Object.values(users).filter((u) => u.role).map((u) => ({ id: u.id, email: u.email, full_name: u.full_name, role: u.role, is_active: true })),
}
const ADMIN_ONLY = new Set(['contact_messages', 'membership_applications', 'volunteer_applications', 'partnership_enquiries', 'newsletter_subscribers', 'event_registrations', 'admin_activity_logs'])
const PUBLIC_READ = new Set(['events', 'stories', 'opportunities', 'site_content'])
for (let i = 1; i <= 30; i++) T.contact_messages.push({ id: 'm' + i, name: 'Visitor ' + i, email: `visitor${i}@example.com`, category: i % 2 ? 'Partnership idea' : 'General question', message: `Hello <b>team</b> ${i}`, consent: true, is_read: i > 5, status: 'pending', internal_notes: null, created_at: new Date(Date.now() - i * 3600e3).toISOString() })
for (let i = 1; i <= 3; i++) T.membership_applications.push({ id: 'ma' + i, name: 'Member ' + i, email: `member${i}@example.com`, category: null, message: 'I would like to join', consent: true, status: i === 3 ? 'approved' : 'pending', internal_notes: null, created_at: now() })
T.volunteer_applications.push({ id: 'va1', name: 'Vol One', email: 'vol@example.com', category: 'Events', message: 'Happy to help', consent: true, status: 'pending', internal_notes: null, created_at: now() })
T.partnership_enquiries.push({ id: 'pe1', name: 'Org One', email: 'org@example.com', category: 'Education', message: 'Partner?', consent: true, status: 'new', internal_notes: null, created_at: now() })
T.newsletter_subscribers.push({ id: 'n1', email: 'sub1@example.com', name: 'Sub One', status: 'subscribed', consent: true, subscribed_at: now(), unsubscribed_at: null, created_at: now() }, { id: 'n2', email: '=cmd@example.com', name: null, status: 'subscribed', consent: true, subscribed_at: now(), unsubscribed_at: null, created_at: now() })
T.events.push({ id: 'e-seed', title: 'Passport Picnic', slug: 'passport-picnic-ab12', description: 'Seed', location: 'Bucharest', starts_on: '2027-01-10', ends_on: null, image_url: null, registration_open: true, is_published: true, published_at: now(), created_at: now() })
T.admin_activity_logs.push({ id: 1, actor_email: 'admin@x.org', action: 'UPDATE', table_name: 'events', record_id: 'e-seed', summary: 'Passport Picnic', details: { is_published: { from: false, to: true } }, created_at: now() })

const cmp = (a, op, v) => {
  const s = a == null ? null : String(a)
  switch (op) {
    case 'eq': return s === v
    case 'neq': return s !== v
    case 'gte': return s !== null && s >= v
    case 'lte': return s !== null && s <= v
    case 'ilike': { const re = new RegExp('^' + v.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$', 'i'); return s !== null && re.test(s) }
    default: return true
  }
}
function filterRows(rows, params) {
  let out = rows
  for (const [k, raw] of params) {
    if (['select', 'order', 'limit', 'offset', 'on_conflict'].includes(k)) continue
    if (k === 'or') {
      const parts = raw.slice(1, -1).split(',').map((p) => { const [c, op, ...r] = p.split('.'); return [c, op, r.join('.')] })
      out = out.filter((r) => parts.some(([c, op, v]) => cmp(r[c], op, v)))
    } else {
      const [op, ...r] = raw.split('.'); const v = r.join('.')
      out = out.filter((row) => cmp(row[k], op, v))
    }
  }
  return out
}
const json = (res, code, body, extra = {}) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*', 'Access-Control-Expose-Headers': 'Content-Range', ...extra }); res.end(body === undefined ? '' : JSON.stringify(body)) }
const body = (req) => new Promise((r) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => r(Buffer.concat(c))) })
export const log = []

createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return json(res, 204)
  const u = new URL(req.url, 'http://x'); const p = u.pathname
  const raw = await body(req); const text = raw.toString()
  const key = req.headers.apikey; const bearer = (req.headers.authorization || '').replace('Bearer ', '')
  if (p === '/__log') return json(res, 200, log)
  if (p === '/__reset') { log.length = 0; return json(res, 200, {}) }
  if (key !== ANON && key !== SERVICE) return json(res, 401, { message: 'Invalid API key' })

  if (p.startsWith('/auth/v1/')) {
    const op = p.slice(9); const b = text ? JSON.parse(text) : {}
    if (op === 'token' && u.searchParams.get('grant_type') === 'password') {
      const us = users[b.email]
      if (!us || us.password !== b.password) return json(res, 400, { error: 'invalid_grant', error_description: 'Invalid login credentials' })
      const t = 'tok-' + randomUUID(); tokens.set(t, us)
      return json(res, 200, { access_token: t, refresh_token: 'ref-' + us.id, expires_in: Number(process.env.EXPIRES || 3600), user: { id: us.id, email: us.email } })
    }
    if (op === 'token') { const us = Object.values(users).find((x) => 'ref-' + x.id === b.refresh_token); if (!us) return json(res, 400, { message: 'bad refresh' }); const t = 'tok-' + randomUUID(); tokens.set(t, us); log.push({ refresh: us.email }); return json(res, 200, { access_token: t, refresh_token: b.refresh_token, expires_in: 3600, user: { id: us.id, email: us.email } }) }
    if (op === 'recover') { log.push({ recover: b.email, redirect: u.searchParams.get('redirect_to') }); return json(res, 200, {}) }
    if (op === 'user' && req.method === 'PUT') { log.push({ setPassword: bearer, len: (b.password || '').length }); return json(res, 200, { id: 'x' }) }
    if (op === 'logout') { log.push({ logout: true }); return json(res, 204) }
    return json(res, 404, { message: 'nope' })
  }
  if (p.startsWith('/storage/v1/object/media/')) {
    const us = tokens.get(bearer); if (!us || !us.role) return json(res, 403, { message: 'denied' })
    log.push({ upload: p, type: req.headers['content-type'], bytes: raw.length })
    return json(res, 200, { Key: p })
  }
  if (p.startsWith('/rest/v1/')) {
    const table = p.slice(9); const rows = T[table]
    if (!rows) return json(res, 404, { message: 'no table' })
    const service = key === SERVICE && bearer === SERVICE
    const us = tokens.get(bearer)
    const isAdmin = us && (us.role === 'admin' || us.role === 'super_admin'), isStaff = us && !!us.role
    const prefer = req.headers.prefer || ''
    if (!service) {
      if (!us && !(key === ANON && bearer === ANON)) return json(res, 401, { message: 'JWT expired', code: 'PGRST301' })
      const anon = !us
      if (req.method !== 'GET') { const ok = table === 'profiles' ? false : ADMIN_ONLY.has(table) ? isAdmin : isStaff; if (!ok) return json(res, 403, { code: '42501', message: 'new row violates row-level security policy' }) }
    }
    let visible = rows
    if (!service) {
      if (!us) visible = PUBLIC_READ.has(table) ? rows.filter((r) => r.is_published) : []
      else if (ADMIN_ONLY.has(table) && !isAdmin) visible = []
      else if (table === 'profiles' && !isAdmin) visible = rows.filter((r) => r.id === us.id)
    }
    if (req.method === 'GET') {
      let out = filterRows(visible, u.searchParams)
      const ord = u.searchParams.get('order')
      if (ord) { const specs = ord.split(',').map((x) => x.split('.')); out = [...out].sort((a, b) => { for (const [c, d] of specs) { const x = a[c] ?? '', y = b[c] ?? ''; if (x !== y) return (x > y ? 1 : -1) * (d === 'desc' ? -1 : 1) } return 0 }) }
      const total = out.length; const off = Number(u.searchParams.get('offset') || 0); const lim = Number(u.searchParams.get('limit') || 1000)
      out = out.slice(off, off + lim)
      const sel = u.searchParams.get('select'); if (sel && sel !== '*') { const cols = sel.split(','); out = out.map((r) => Object.fromEntries(cols.filter((c) => c in r).map((c) => [c, r[c]]))) }
      return json(res, 200, out, prefer.includes('count=exact') ? { 'Content-Range': `${out.length ? off : '*'}-${off + out.length - 1}/${total}` } : {})
    }
    if (req.method === 'POST') {
      const items = [].concat(JSON.parse(text)); const created = []
      for (const it of items) {
        if (it.slug && rows.some((r) => r.slug === it.slug)) return json(res, 409, { code: '23505', message: 'duplicate key' })
        if (table === 'newsletter_subscribers' && u.searchParams.get('on_conflict') === 'email') { const ex = rows.find((r) => r.email === it.email); if (ex) { Object.assign(ex, it); created.push(ex); continue } }
        const row = { id: randomUUID(), created_at: now(), updated_at: now(), is_read: false, is_published: false, ...(['contact_messages', 'membership_applications', 'volunteer_applications'].includes(table) ? { status: 'pending' } : {}), ...(table === 'partnership_enquiries' ? { status: 'new' } : {}), ...it }
        rows.push(row); created.push(row)
      }
      log.push({ post: table, service, by: bearer === SERVICE ? 'service' : 'user', rows: created.map((r) => ({ ...r })) })
      return prefer.includes('return=representation') ? json(res, 201, created) : json(res, 201)
    }
    if (req.method === 'PATCH') {
      const hit = filterRows(visible, u.searchParams); const b = JSON.parse(text)
      hit.forEach((r) => Object.assign(r, b, { updated_at: now() }))
      return prefer.includes('return=representation') ? json(res, 200, hit) : json(res, 204)
    }
    if (req.method === 'DELETE') {
      const hit = new Set(filterRows(visible, u.searchParams)); T[table] = rows.filter((r) => !hit.has(r)); Object.defineProperty(T, table, { value: T[table], writable: true, enumerable: true, configurable: true })
      return json(res, 204)
    }
  }
  json(res, 404, { message: 'not found' })
}).listen(54321, '127.0.0.1', () => console.log('mock supabase on 54321'))
