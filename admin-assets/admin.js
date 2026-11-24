/* HomeAFar admin dashboard. Plain JavaScript, no dependencies, no build step.
 * Talks to Supabase (Auth, PostgREST, Storage) with the PUBLIC anon key and the signed-in
 * admin's own token. Every read and write is enforced again by Row Level Security in the
 * database, so hiding a menu item or route here is a convenience, never the protection. */
(() => {
  'use strict';

  const SKEY = 'homeafar-admin-session';
  const PAGE = 20;
  const $app = document.getElementById('app');
  const $toasts = document.getElementById('toasts');
  let cfg = null;
  let session = null;
  let profile = null;
  let renderId = 0;

  /* ---------- helpers ---------- */
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clean = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max || 10000);
  const fmtDay = (d) => (d ? new Date(d + (String(d).length === 10 ? 'T00:00:00Z' : '')).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: String(d).length === 10 ? 'UTC' : undefined }) : '');
  const fmtDT = (d) => (d ? new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
  const today = () => new Date().toISOString().slice(0, 10);
  const slugify = (s) => (String(s).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'item') + '-' + Math.random().toString(36).slice(2, 6);
  const toLocalInput = (iso) => { if (!iso) return ''; const d = new Date(iso); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
  const ROLE = { super_admin: 'Super admin', admin: 'Admin', editor: 'Editor' };
  const isAdmin = () => !!profile && (profile.role === 'admin' || profile.role === 'super_admin');
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

  function toast(msg, err) {
    const el = document.createElement('div');
    el.className = 'toast' + (err ? ' err' : '');
    el.textContent = msg;
    $toasts.appendChild(el);
    setTimeout(() => el.remove(), err ? 6500 : 3500);
  }

  const badgeClass = (s) => ({
    pending: 'b-warn', new: 'b-warn', registered: 'b-warn', in_review: 'b-warn', unread: 'b-bad', draft: '',
    approved: 'b-ok', resolved: 'b-ok', accepted: 'b-ok', confirmed: 'b-ok', attended: 'b-ok', subscribed: 'b-ok', published: 'b-ok',
    rejected: 'b-bad', declined: 'b-bad', cancelled: 'b-bad', unsubscribed: 'b-bad',
  }[s] || '');
  const label = (s) => String(s).replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
  const badge = (s, text) => `<span class="badge ${badgeClass(s)}">${esc(text || label(s))}</span>`;

  /* ---------- auth + data client ---------- */
  function loadSession() { try { session = JSON.parse(localStorage.getItem(SKEY) || 'null'); } catch { session = null; } }
  function saveSession(s) { session = s; try { localStorage.setItem(SKEY, JSON.stringify(s)); } catch {} }
  function clearSession() { session = null; profile = null; try { localStorage.removeItem(SKEY); } catch {} }
  const toSession = (j) => ({ access_token: j.access_token, refresh_token: j.refresh_token, expires_at: Math.floor(Date.now() / 1000) + (j.expires_in || 3600), user: j.user });

  async function authFetch(path, { method = 'POST', body, token, query = '' } = {}) {
    const r = await fetch(`${cfg.url}/auth/v1/${path}${query}`, {
      method,
      headers: { apikey: cfg.anonKey, 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    let j = null;
    try { j = await r.json(); } catch {}
    if (!r.ok) { const e = new Error((j && (j.msg || j.error_description || j.message)) || 'Request failed'); e.status = r.status; throw e; }
    return j;
  }

  let refreshing = null;
  async function token() {
    if (!session) { const e = new Error('Signed out'); e.status = 401; throw e; }
    if (session.expires_at - 60 > Date.now() / 1000) return session.access_token;
    if (!refreshing) {
      refreshing = authFetch('token', { query: '?grant_type=refresh_token', body: { refresh_token: session.refresh_token } })
        .then((j) => saveSession(toSession(j)))
        .catch((e) => { clearSession(); throw e; })
        .finally(() => { refreshing = null; });
    }
    await refreshing;
    return session.access_token;
  }

  function friendly(j, status) {
    const code = j && j.code;
    if (code === '23505') return 'That already exists. Try a different title.';
    if (code === '23514' || code === '22001') return 'One of the values is not allowed. Check the field limits and formats.';
    if (code === '42501' || status === 401 || status === 403) return "You don't have permission to do that.";
    return (j && j.message) || 'Something went wrong. Please try again.';
  }

  async function rest(table, { q = '', method = 'GET', body, prefer, count } = {}) {
    const t = await token();
    const headers = { apikey: cfg.anonKey, Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' };
    const pf = [];
    if (prefer) pf.push(prefer);
    if (count) pf.push('count=exact');
    if (pf.length) headers.Prefer = pf.join(',');
    const r = await fetch(`${cfg.url}/rest/v1/${table}${q ? '?' + q : ''}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    if (!r.ok) {
      let j = null;
      try { j = await r.json(); } catch {}
      const e = new Error(friendly(j, r.status));
      e.status = r.status;
      throw e;
    }
    const txt = await r.text();
    let total = null;
    const cr = r.headers.get('content-range');
    if (cr && cr.includes('/')) { const n = cr.split('/')[1]; total = n === '*' ? null : Number(n); }
    return { data: txt ? JSON.parse(txt) : null, total };
  }
  const countOf = async (table, filter) => (await rest(table, { q: `select=id&limit=1${filter ? '&' + filter : ''}`, count: true })).total || 0;

  async function uploadImage(file, folder) {
    const types = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
    if (!types[file.type]) throw new Error('Use a JPG, PNG, WebP or GIF image.');
    if (file.size > 5 * 1024 * 1024) throw new Error('The image is larger than 5 MB.');
    const t = await token();
    const path = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${types[file.type]}`;
    const r = await fetch(`${cfg.url}/storage/v1/object/media/${path}`, {
      method: 'POST',
      headers: { apikey: cfg.anonKey, Authorization: 'Bearer ' + t, 'Content-Type': file.type, 'x-upsert': 'false', 'cache-control': 'max-age=31536000' },
      body: file,
    });
    if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? "You don't have permission to upload images." : 'The image could not be uploaded. Try a smaller file.');
    return `${cfg.url}/storage/v1/object/public/media/${path}`;
  }

  /* ---------- overlays ---------- */
  const stack = [];
  function overlay(html, { center = false } = {}) {
    const opener = document.activeElement;
    const el = document.createElement('div');
    el.className = 'overlay' + (center ? ' center' : '');
    el.innerHTML = html;
    document.body.appendChild(el);
    const api = { el, close() { const i = stack.indexOf(api); if (i >= 0) stack.splice(i, 1); el.remove(); if (opener && opener.focus) opener.focus(); } };
    el.addEventListener('mousedown', (e) => { if (e.target === el) api.close(); });
    stack.push(api);
    const first = el.querySelector('[autofocus],input:not([type=hidden]),textarea,select,button');
    if (first) first.focus();
    return api;
  }
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (stack.length) stack[stack.length - 1].close();
    else document.querySelector('.shell.open')?.classList.remove('open');
  });

  function confirmDialog({ title, text, confirm = 'Delete', danger = true }) {
    return new Promise((resolve) => {
      const o = overlay(`<div class="dialog sm" role="alertdialog" aria-modal="true" aria-labelledby="cdt"><h2 id="cdt">${esc(title)}</h2><p>${esc(text)}</p><div class="btnrow"><button class="btn ${danger ? 'danger' : 'primary'}" data-ok>${esc(confirm)}</button><button class="btn" data-cancel autofocus>Cancel</button></div></div>`, { center: true });
      let done = false;
      const fin = (v) => { if (done) return; done = true; o.close(); resolve(v); };
      o.el.querySelector('[data-ok]').addEventListener('click', () => fin(true));
      o.el.querySelector('[data-cancel]').addEventListener('click', () => fin(false));
      const orig = o.close;
      o.close = () => { orig(); fin(false); };
    });
  }

  /* ---------- router + shell ---------- */
  const pathKey = () => {
    const p = location.pathname.replace(/\/+$/, '');
    if (p === '/admin' || p === '/admin-app' || p === '') return '';
    return p.replace(/^\/(?:admin|admin-app)\//, '');
  };
  function navigate(url, replace) { history[replace ? 'replaceState' : 'pushState'](null, '', url); render(); }
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[data-link]');
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
    e.preventDefault();
    navigate(a.getAttribute('href'));
  });
  window.addEventListener('popstate', render);

  const NAV = [
    ['', 'Dashboard', 'staff', null],
    ['messages', 'Messages', 'admin', 'Inbox'], ['membership', 'Membership', 'admin', 'Inbox'], ['volunteers', 'Volunteers', 'admin', 'Inbox'], ['partnerships', 'Partnerships', 'admin', 'Inbox'],
    ['events', 'Events', 'staff', 'Website'], ['registrations', 'Registrations', 'admin', 'Website'], ['stories', 'Stories', 'staff', 'Website'], ['opportunities', 'Opportunities', 'staff', 'Website'], ['content', 'Site content', 'staff', 'Website'],
    ['newsletter', 'Newsletter', 'admin', 'Audience'],
    ['activity', 'Activity log', 'admin', 'System'],
  ];

  function ensureShell() {
    if (document.querySelector('.shell')) return;
    let group = null;
    const links = NAV.filter((n) => n[2] === 'staff' || isAdmin()).map((n) => {
      const g = n[3] && n[3] !== group ? `<div class="nav-group">${esc(n[3])}</div>` : '';
      if (n[3]) group = n[3];
      return `${g}<a href="/admin${n[0] ? '/' + n[0] : ''}" data-link data-key="${esc(n[0])}">${esc(n[1])}<span class="count" data-badge="${esc(n[0])}" hidden></span></a>`;
    }).join('');
    $app.innerHTML = `<div class="shell">
      <div class="top"><button class="burger" aria-label="Open menu" aria-expanded="false" aria-controls="side">☰</button><b>HomeAFar admin</b></div>
      <button class="scrim" aria-label="Close menu" hidden></button>
      <aside class="side" id="side">
        <a class="brand" href="/admin" data-link><span class="logo"><img src="/images/brand/homeafar-logo-132.webp" alt="" width="34" height="34"></span><span><b>HomeAFar</b><small>Admin dashboard</small></span></a>
        <nav class="nav" aria-label="Admin">${links}</nav>
        <div class="side-foot"><div class="who">${esc(profile.email || session.user.email || '')}</div><div class="role">${esc(ROLE[profile.role] || profile.role)}</div>
          <a class="site" href="/" target="_blank" rel="noopener">View public site</a><br><button class="btn sm" data-logout>Sign out</button></div>
      </aside>
      <main class="main" id="main" tabindex="-1"></main></div>`;
    const shell = $app.querySelector('.shell');
    const burger = shell.querySelector('.burger');
    const setOpen = (o) => { shell.classList.toggle('open', o); burger.setAttribute('aria-expanded', String(o)); shell.querySelector('.scrim').hidden = !o; };
    burger.addEventListener('click', () => setOpen(!shell.classList.contains('open')));
    shell.querySelector('.scrim').addEventListener('click', () => setOpen(false));
    shell.querySelector('.nav').addEventListener('click', (e) => { if (e.target.closest('a')) setOpen(false); });
    shell.querySelector('[data-logout]').addEventListener('click', logout);
    if (isAdmin()) loadNavBadges();
  }
  async function loadNavBadges() {
    const set = (k, n) => { const el = document.querySelector(`[data-badge="${k}"]`); if (el) { el.textContent = n > 99 ? '99+' : n; el.hidden = !n; } };
    try {
      const [m, a, v, p] = await Promise.all([countOf('contact_messages', 'is_read=eq.false'), countOf('membership_applications', 'status=eq.pending'), countOf('volunteer_applications', 'status=eq.pending'), countOf('partnership_enquiries', 'status=eq.new')]);
      set('messages', m); set('membership', a); set('volunteers', v); set('partnerships', p);
    } catch {}
  }
  const refreshBadges = () => { if (isAdmin() && document.querySelector('.shell')) loadNavBadges(); };

  async function logout() {
    try { if (session) await authFetch('logout', { token: session.access_token }); } catch {}
    clearSession();
    $app.innerHTML = '';
    navigate('/admin/login', true);
  }

  async function loadProfile() {
    const { data } = await rest('profiles', { q: `id=eq.${encodeURIComponent(session.user.id)}&select=id,email,full_name,role,is_active` });
    if (!data || !data[0] || !data[0].is_active) { const e = new Error("This account doesn't have admin access."); e.noAccess = true; throw e; }
    profile = data[0];
  }

  const VIEWS = Object.create(null);
  async function render() {
    const my = ++renderId;
    const key = pathKey();
    stack.splice(0).forEach((o) => o.el.remove());
    if (key === 'reset') return viewReset();
    if (!session) {
      if (key !== 'login') return navigate('/admin/login', true);
      return viewLogin();
    }
    if (!profile) {
      try { await loadProfile(); } catch (e) {
        const msg = e.noAccess ? e.message : 'Please sign in again.';
        clearSession();
        history.replaceState(null, '', '/admin/login');
        return viewLogin({ error: msg });
      }
      if (my !== renderId) return;
    }
    if (key === 'login') return navigate('/admin', true);
    const view = VIEWS[key];
    ensureShell();
    document.querySelectorAll('.nav a').forEach((a) => { if (a.dataset.key === key) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    const main = document.getElementById('main');
    if (!view || (view.admin && !isAdmin())) {
      main.innerHTML = `<div class="empty card"><h3>${view ? "You don't have access to this section" : 'Page not found'}</h3><p>${view ? 'Ask a super admin if you need it.' : 'That page does not exist.'}</p><a class="btn primary" href="/admin" data-link>Back to dashboard</a></div>`;
      return;
    }
    main.innerHTML = view.skeleton || '<span class="skel l"></span>';
    try { await view.run(main, my); } catch (e) {
      if (my !== renderId) return;
      if (e.status === 401 && !session) { return navigate('/admin/login', true); }
      main.innerHTML = `<div class="banner err">${esc(e.message || 'This page could not be loaded.')}</div><button class="btn" data-retry>Try again</button>`;
      main.querySelector('[data-retry]').addEventListener('click', render);
    }
  }
  const stale = (id) => id !== renderId;

  /* ---------- sign in / reset ---------- */
  function authFrame(inner) {
    $app.innerHTML = `<div class="login"><div class="card"><a class="brand" href="/" aria-label="HomeAFar home"><span class="logo"><img src="/images/brand/homeafar-logo-132.webp" alt="" width="34" height="34"></span><span><b>HomeAFar</b><small>Admin dashboard</small></span></a>${inner}</div></div>`;
  }

  function viewLogin({ error, notice } = {}) {
    authFrame(`<h1>Sign in</h1><p class="sub">For HomeAFar administrators only.</p>
      ${error ? `<div class="banner err" role="alert">${esc(error)}</div>` : ''}${notice ? `<div class="banner ok">${esc(notice)}</div>` : ''}
      <form id="f" novalidate>
        <div class="field"><label for="em">Email</label><input id="em" type="email" autocomplete="username" required autofocus></div>
        <div class="field"><label for="pw">Password</label><input id="pw" type="password" autocomplete="current-password" required></div>
        <button class="btn primary" style="width:100%" type="submit">Sign in</button>
      </form>
      <p style="margin:14px 0 0;text-align:center"><button class="linkbtn" id="forgot" type="button">Forgot your password?</button></p>`);
    const f = document.getElementById('f');
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = clean(f.em.value, 254).toLowerCase();
      const pw = f.pw.value;
      if (!email || !pw) return toast('Enter your email and password.', true);
      const btn = f.querySelector('button[type=submit]');
      btn.disabled = true; btn.textContent = 'Signing in…';
      try {
        saveSession(toSession(await authFetch('token', { query: '?grant_type=password', body: { email, password: pw } })));
        profile = null;
        navigate('/admin', true);
      } catch (err) {
        btn.disabled = false; btn.textContent = 'Sign in';
        toast(err.status === 429 ? 'Too many attempts. Wait a few minutes and try again.' : 'Incorrect email or password.', true);
      }
    });
    document.getElementById('forgot').addEventListener('click', viewForgot);
  }

  function viewForgot() {
    authFrame(`<h1>Reset password</h1><p class="sub">Enter your admin email and we'll send you a reset link.</p>
      <form id="f" novalidate><div class="field"><label for="em">Email</label><input id="em" type="email" autocomplete="username" required autofocus></div>
      <button class="btn primary" style="width:100%" type="submit">Send reset link</button></form>
      <p style="margin:14px 0 0;text-align:center"><button class="linkbtn" id="back" type="button">Back to sign in</button></p>`);
    document.getElementById('back').addEventListener('click', () => viewLogin());
    const f = document.getElementById('f');
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = clean(f.em.value, 254).toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return toast('Enter a valid email address.', true);
      f.querySelector('button').disabled = true;
      try {
        await authFetch('recover', { query: `?redirect_to=${encodeURIComponent(location.origin + '/admin/reset')}`, body: { email } });
        // Same message whether or not the address exists, so this can't be used to find admin emails.
        viewLogin({ notice: 'If that email belongs to an admin account, a reset link is on its way.' });
      } catch (err) {
        f.querySelector('button').disabled = false;
        toast(err.status === 429
          ? 'Too many reset requests. Wait a few minutes before trying again.'
          : 'We could not send a reset link just now. Please try again later.', true);
      }
    });
  }

  function viewReset() {
    const hp = new URLSearchParams(location.hash.replace(/^#/, ''));
    const rt = hp.get('type') === 'recovery' ? hp.get('access_token') : null;
    const problem = hp.get('error_description');
    if (!rt) {
      return authFrame(`<h1>Reset link problem</h1><div class="banner err">${esc(problem ? problem.replace(/\+/g, ' ') : 'This reset link is missing or has expired.')}</div><a class="btn primary" href="/admin/login" data-link>Back to sign in</a>`);
    }
    history.replaceState(null, '', '/admin/reset');
    authFrame(`<h1>Choose a new password</h1><p class="sub">Use at least 12 characters.</p>
      <form id="f" novalidate>
        <div class="field"><label for="p1">New password</label><input id="p1" type="password" autocomplete="new-password" minlength="12" required autofocus></div>
        <div class="field"><label for="p2">Confirm password</label><input id="p2" type="password" autocomplete="new-password" required></div>
        <button class="btn primary" style="width:100%" type="submit">Save password</button></form>`);
    const f = document.getElementById('f');
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (f.p1.value.length < 12) return toast('Use at least 12 characters.', true);
      if (f.p1.value !== f.p2.value) return toast('The two passwords do not match.', true);
      f.querySelector('button').disabled = true;
      try {
        await authFetch('user', { method: 'PUT', token: rt, body: { password: f.p1.value } });
        clearSession();
        history.replaceState(null, '', '/admin/login');
        viewLogin({ notice: 'Password updated. Sign in with your new password.' });
      } catch (err) {
        f.querySelector('button').disabled = false;
        toast(err.message || 'Could not update the password. Request a new link.', true);
      }
    });
  }

  /* ---------- generic list view ---------- */
  const SKEL_TABLE = '<div class="tablewrap"><span class="skel l"></span><span class="skel l"></span><span class="skel l"></span><span class="skel l"></span><span class="skel l"></span></div>';
  const head = (c) => `<div class="page-head"><div><h1>${esc(c.title)}</h1>${c.lead ? `<p>${esc(c.lead)}</p>` : ''}</div><div class="quick">${c.headerActions || ''}</div></div>`;

  async function listView(main, c, my) {
    const P = new URLSearchParams(location.search);
    const st = { q: P.get('q') || '', status: P.get('status') || '', from: P.get('from') || '', to: P.get('to') || '', page: Math.max(0, parseInt(P.get('page') || '0', 10) || 0) };
    const opts = c.statusOptions || [];
    if (st.status && !opts.some((o) => o[0] === st.status)) st.status = '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(st.from)) st.from = '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(st.to)) st.to = '';
    st.q = clean(st.q, 100);
    let rows = [];

    main.innerHTML = `${head(c)}<div id="banner"></div>
      <div class="toolbar">
        <div class="grow"><label class="sr" for="q">Search</label><input id="q" type="search" placeholder="${esc(c.searchHint || 'Search')}" value="${esc(st.q)}" maxlength="100"></div>
        ${opts.length ? `<label class="sr" for="status">Filter by status</label><select id="status"><option value="">${esc(c.allLabel || 'All statuses')}</option>${opts.map((o) => `<option value="${esc(o[0])}"${st.status === o[0] ? ' selected' : ''}>${esc(o[1])}</option>`).join('')}</select>` : ''}
        ${c.dates ? `<label class="mini">From <input id="from" type="date" value="${esc(st.from)}"></label><label class="mini">To <input id="to" type="date" value="${esc(st.to)}"></label>` : ''}
        ${c.extraToolbar || ''}
      </div><div id="results">${SKEL_TABLE}</div>`;
    const results = main.querySelector('#results');

    function buildQuery(limit, offset) {
      const parts = [`select=${c.select || '*'}`, `order=${c.order}`, `limit=${limit}`, `offset=${offset}`];
      const t = st.q.replace(/[(),*%\\"']/g, ' ').trim();
      if (t && c.search) parts.push('or=(' + c.search.map((f) => `${f}.ilike.*${encodeURIComponent(t)}*`).join(',') + ')');
      if (st.status) parts.push(c.statusQuery(st.status));
      if (st.from) parts.push(`created_at=gte.${st.from}T00:00:00`);
      if (st.to) parts.push(`created_at=lte.${st.to}T23:59:59`);
      if (c.extraQuery) parts.push(...c.extraQuery(P).filter(Boolean));
      return parts.join('&');
    }
    function syncUrl() {
      const p = new URLSearchParams(location.search);
      ['q', 'status', 'from', 'to', 'page'].forEach((k) => p.delete(k));
      if (st.q) p.set('q', st.q); if (st.status) p.set('status', st.status); if (st.from) p.set('from', st.from); if (st.to) p.set('to', st.to); if (st.page) p.set('page', st.page);
      p.delete('new');
      const s = p.toString();
      history.replaceState(null, '', location.pathname + (s ? '?' + s : ''));
    }

    async function load(silent = false) {
      if (!silent) results.innerHTML = SKEL_TABLE;
      syncUrl();
      let res;
      try { res = await rest(c.table, { q: buildQuery(PAGE, st.page * PAGE), count: true }); } catch (e) {
        if (stale(my)) return;
        results.innerHTML = `<div class="banner err">${esc(e.message)}</div><button class="btn" data-retry>Try again</button>`;
        results.querySelector('[data-retry]').addEventListener('click', load);
        return;
      }
      if (stale(my)) return;
      rows = res.data || [];
      const total = res.total == null ? rows.length : res.total;
      if (!rows.length) {
        const filtered = st.q || st.status || st.from || st.to;
        results.innerHTML = `<div class="empty card"><h3>${filtered ? 'Nothing matches those filters' : esc(c.emptyTitle || 'Nothing here yet')}</h3><p>${filtered ? 'Try a different search or clear the filters.' : esc(c.emptyText || '')}</p>${filtered ? '<button class="btn" data-clear>Clear filters</button>' : c.emptyAction || ''}</div>`;
        const clr = results.querySelector('[data-clear]');
        if (clr) clr.addEventListener('click', () => { st.q = st.status = st.from = st.to = ''; st.page = 0; main.querySelectorAll('#q,#status,#from,#to').forEach((i) => { i.value = ''; }); load(); });
        return;
      }
      const from = st.page * PAGE + 1;
      const to = st.page * PAGE + rows.length;
      results.innerHTML = `<div class="tablewrap"><table><thead><tr>${c.cols.map((k) => `<th scope="col">${esc(k.label)}</th>`).join('')}<th scope="col"><span class="sr">Actions</span></th></tr></thead><tbody>
        ${rows.map((r) => `<tr class="row ${c.rowClass ? c.rowClass(r) : ''}" data-id="${esc(r.id)}" ${c.onOpen ? 'tabindex="0"' : ''}>${c.cols.map((k) => `<td data-label="${esc(k.label)}">${k.render(r)}</td>`).join('')}<td class="actions">${c.actions ? c.actions(r) : ''}</td></tr>`).join('')}
        </tbody></table></div>
        <div class="pager"><span>Showing ${from}–${to} of ${total}</span><span class="btnrow" style="margin:0"><button class="btn sm" data-page="-1" ${st.page ? '' : 'disabled'}>Previous</button><button class="btn sm" data-page="1" ${to >= total ? 'disabled' : ''}>Next</button></span></div>`;
    }

    results.addEventListener('click', (e) => {
      const pg = e.target.closest('[data-page]');
      if (pg && !pg.disabled) { st.page = Math.max(0, st.page + Number(pg.dataset.page)); load(); window.scrollTo({ top: 0 }); return; }
      const tr = e.target.closest('tr.row');
      if (!tr) return;
      const row = rows.find((r) => String(r.id) === tr.dataset.id);
      if (!row) return;
      const act = e.target.closest('[data-act]');
      if (act) { e.preventDefault(); if (c.onAction) c.onAction(act.dataset.act, row, load, ctx); return; }
      if (e.target.closest('a,button,input,select,label')) return;
      if (c.onOpen) c.onOpen(row, load, ctx);
    });
    results.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.target.tagName !== 'TR' || !c.onOpen) return;
      const row = rows.find((r) => String(r.id) === e.target.dataset.id);
      if (row) c.onOpen(row, load, ctx);
    });

    const onFilter = () => { st.q = clean(main.querySelector('#q').value, 100); st.status = main.querySelector('#status') ? main.querySelector('#status').value : ''; st.from = main.querySelector('#from') ? main.querySelector('#from').value : ''; st.to = main.querySelector('#to') ? main.querySelector('#to').value : ''; st.page = 0; load(); };
    main.querySelector('#q').addEventListener('input', debounce(onFilter, 350));
    main.querySelectorAll('#status,#from,#to').forEach((i) => i.addEventListener('change', onFilter));

    const ctx = { load, buildQuery, state: st, main, params: P };
    if (c.wire) c.wire(ctx);
    await load();
    const poll = setInterval(() => {
      if (stale(my)) return clearInterval(poll);
      if (!document.hidden) { load(true); refreshBadges(); }
    }, 10000);
  }

  /* ---------- inbox sections (messages, applications, enquiries, registrations) ---------- */
  const personCols = (extra) => [
    { label: 'Name', render: (r) => `<span class="strong">${esc(r.name)}</span>` },
    { label: 'Email', render: (r) => esc(r.email) },
    ...extra,
    { label: 'Received', render: (r) => esc(fmtDT(r.created_at)) },
  ];
  const INBOX = {
    messages: {
      title: 'Messages', lead: 'Messages sent through the contact form.', table: 'contact_messages', admin: true,
      search: ['name', 'email', 'category', 'message'], searchHint: 'Search by name, email or subject',
      statusOptions: [['unread', 'Unread'], ['read', 'Read'], ['pending', 'Pending'], ['resolved', 'Resolved']], allLabel: 'All messages',
      statusQuery: (s) => (s === 'unread' ? 'is_read=eq.false' : s === 'read' ? 'is_read=eq.true' : `status=eq.${s}`),
      dates: true, read: true, review: null,
      cols: [
        { label: 'Name', render: (r) => `<span class="strong">${esc(r.name)}</span>` },
        { label: 'Email', render: (r) => esc(r.email) },
        { label: 'Subject', render: (r) => esc(r.category || '—') },
        { label: 'Status', render: (r) => (r.is_read ? '' : badge('unread', 'Unread') + ' ') + badge(r.status) },
        { label: 'Received', render: (r) => esc(fmtDT(r.created_at)) },
      ],
      fields: [['category', 'Subject'], ['message', 'Message'], ['consent', 'Agreed to be contacted']],
      statuses: [['pending', 'Pending'], ['resolved', 'Resolved']],
      emptyTitle: 'No messages yet', emptyText: 'Messages from the contact form will appear here.',
    },
    membership: {
      title: 'Membership applications', lead: 'People who asked to become members.', table: 'membership_applications', admin: true,
      search: ['name', 'email', 'category', 'message'], searchHint: 'Search by name or email',
      statusOptions: [['pending', 'Pending'], ['approved', 'Approved'], ['rejected', 'Rejected']], dates: true,
      cols: personCols([{ label: 'Status', render: (r) => badge(r.status) }]),
      fields: [['category', 'Interest'], ['message', 'Message'], ['consent', 'Agreed to be contacted']],
      statuses: [['pending', 'Pending'], ['approved', 'Approved'], ['rejected', 'Rejected']], review: ['approved', 'rejected'],
      emptyTitle: 'No applications yet', emptyText: 'Membership applications from the Get involved page will appear here.',
    },
    volunteers: {
      title: 'Volunteer applications', lead: 'People who offered to volunteer.', table: 'volunteer_applications', admin: true,
      search: ['name', 'email', 'category', 'message'], searchHint: 'Search by name or email',
      statusOptions: [['pending', 'Pending'], ['approved', 'Approved'], ['rejected', 'Rejected']], dates: true,
      cols: personCols([{ label: 'Status', render: (r) => badge(r.status) }]),
      fields: [['category', 'Area of interest'], ['message', 'Message'], ['consent', 'Agreed to be contacted']],
      statuses: [['pending', 'Pending'], ['approved', 'Approved'], ['rejected', 'Rejected']], review: ['approved', 'rejected'],
      emptyTitle: 'No volunteer applications yet', emptyText: 'Volunteer applications will appear here.',
    },
    partnerships: {
      title: 'Partnership enquiries', lead: 'Organisations that want to work with HomeAFar.', table: 'partnership_enquiries', admin: true,
      search: ['name', 'email', 'category', 'message'], searchHint: 'Search by name or email',
      statusOptions: [['new', 'New'], ['in_review', 'In review'], ['accepted', 'Accepted'], ['declined', 'Declined']], dates: true,
      cols: personCols([{ label: 'Status', render: (r) => badge(r.status) }]),
      fields: [['category', 'Type of partnership'], ['message', 'Message'], ['consent', 'Agreed to be contacted']],
      statuses: [['new', 'New'], ['in_review', 'In review'], ['accepted', 'Accepted'], ['declined', 'Declined']], review: ['accepted', 'declined'],
      emptyTitle: 'No enquiries yet', emptyText: 'Partnership enquiries will appear here.',
    },
    registrations: {
      title: 'Event registrations', lead: 'People who registered for an event.', table: 'event_registrations', admin: true,
      search: ['name', 'email', 'event_title'], searchHint: 'Search by name, email or event',
      statusOptions: [['registered', 'Registered'], ['confirmed', 'Confirmed'], ['attended', 'Attended'], ['cancelled', 'Cancelled']], dates: true,
      extraQuery: (P) => (/^[0-9a-f-]{36}$/i.test(P.get('event') || '') ? [`event_id=eq.${P.get('event')}`] : []),
      cols: personCols([{ label: 'Event', render: (r) => esc(r.event_title || '—') }, { label: 'Status', render: (r) => badge(r.status) }]),
      fields: [['event_title', 'Event'], ['message', 'Message'], ['consent', 'Agreed to be contacted']],
      statuses: [['registered', 'Registered'], ['confirmed', 'Confirmed'], ['attended', 'Attended'], ['cancelled', 'Cancelled']], review: null,
      emptyTitle: 'No registrations yet', emptyText: 'Registrations from the Events page will appear here.',
    },
  };

  function inboxConfig(key) {
    const d = INBOX[key];
    return {
      ...d, order: 'created_at.desc',
      statusQuery: d.statusQuery || ((s) => `status=eq.${s}`),
      rowClass: (r) => (d.read && !r.is_read ? 'unread' : ''),
      actions: () => '<button class="btn sm" data-act="open">Open</button>',
      onAction: (a, row, reload) => openInbox(d, row, reload),
      onOpen: (row, reload) => openInbox(d, row, reload),
    };
  }

  function openInbox(d, row, reload) {
    const reviewBtns = d.review ? `<div class="btnrow" style="margin-bottom:14px"><button class="btn primary" data-set="${d.review[0]}">${esc(label(d.review[0]))}</button><button class="btn danger" data-set="${d.review[1]}">${esc(label(d.review[1]))}</button></div>` : '';
    const o = overlay(`<aside class="drawer" role="dialog" aria-modal="true" aria-labelledby="dt">
      <div class="dhead"><div><h2 id="dt">${esc(row.name)}</h2><div id="dbadge"></div></div><button class="x" data-close aria-label="Close">×</button></div>
      <dl class="kv"><div><dt>Email</dt><dd><a href="mailto:${esc(encodeURIComponent(row.email))}">${esc(row.email)}</a></dd></div>
        ${d.fields.map(([k, l]) => `<div><dt>${esc(l)}</dt><dd>${k === 'consent' ? (row[k] ? 'Yes' : 'No') : esc(row[k] || '—')}</dd></div>`).join('')}
        <div><dt>Received</dt><dd>${esc(fmtDT(row.created_at))}</dd></div></dl>
      ${reviewBtns}
      <div class="field"><label for="st">Status</label><select id="st">${d.statuses.map((s) => `<option value="${esc(s[0])}"${row.status === s[0] ? ' selected' : ''}>${esc(s[1])}</option>`).join('')}</select></div>
      <div class="field"><label for="nt">Internal notes</label><textarea id="nt" maxlength="5000" placeholder="Only admins can see these notes.">${esc(row.internal_notes || '')}</textarea></div>
      <div class="btnrow"><button class="btn primary" data-save>Save changes</button>
        <a class="btn" href="mailto:${esc(encodeURIComponent(row.email))}?subject=${esc(encodeURIComponent('Re: ' + (row.category || 'Your message to HomeAFar')))}">Reply by email</a>
        ${d.read ? '<button class="btn" data-read></button>' : ''}<button class="btn danger" data-del>Delete</button></div></aside>`);
    const el = o.el;
    const paint = () => { el.querySelector('#dbadge').innerHTML = (d.read && !row.is_read ? badge('unread', 'Unread') + ' ' : '') + badge(row.status); const rb = el.querySelector('[data-read]'); if (rb) rb.textContent = row.is_read ? 'Mark as unread' : 'Mark as read'; };
    paint();
    const patch = async (body, okMsg) => {
      const { data } = await rest(d.table, { method: 'PATCH', q: `id=eq.${encodeURIComponent(row.id)}`, body, prefer: 'return=representation' });
      if (!data || !data[0]) throw new Error("That change wasn't saved. You may not have permission.");
      Object.assign(row, data[0]);
      paint(); reload(); refreshBadges();
      if (okMsg) toast(okMsg);
    };
    el.querySelector('[data-close]').addEventListener('click', o.close);
    const save = async (status) => {
      const body = { status: status || el.querySelector('#st').value, internal_notes: clean(el.querySelector('#nt').value, 5000) || null };
      if (d.review && body.status !== row.status) { body.reviewed_by = session.user.id; body.reviewed_at = new Date().toISOString(); }
      try { await patch(body, 'Saved'); el.querySelector('#st').value = row.status; } catch (e) { toast(e.message, true); }
    };
    el.querySelector('[data-save]').addEventListener('click', () => save());
    el.querySelectorAll('[data-set]').forEach((b) => b.addEventListener('click', () => save(b.dataset.set)));
    const rb = el.querySelector('[data-read]');
    if (rb) rb.addEventListener('click', async () => { try { await patch({ is_read: !row.is_read }, row.is_read ? 'Marked as unread' : 'Marked as read'); } catch (e) { toast(e.message, true); } });
    el.querySelector('[data-del]').addEventListener('click', async () => {
      if (!(await confirmDialog({ title: 'Delete this entry?', text: `This permanently removes ${row.name}'s submission. It can't be undone.` }))) return;
      try { await rest(d.table, { method: 'DELETE', q: `id=eq.${encodeURIComponent(row.id)}` }); o.close(); toast('Deleted'); reload(); refreshBadges(); } catch (e) { toast(e.message, true); }
    });
    if (d.read && !row.is_read) patch({ is_read: true }).catch(() => {});
  }

  Object.keys(INBOX).forEach((key) => {
    VIEWS[key] = { admin: true, skeleton: SKEL_TABLE, run: (main, my) => listView(main, inboxConfig(key), my) };
  });

  /* ---------- content sections (events, stories, opportunities, site content) ---------- */
  const publishBadge = (r) => badge(r.is_published ? 'published' : 'draft', r.is_published ? 'Published' : 'Draft');
  const SECTIONS = [['homepage', 'Homepage'], ['featured', 'Featured section'], ['announcements', 'Community announcements'], ['updates', 'Organisational updates']];
  const CONTENT = {
    events: {
      title: 'Events', singular: 'event', lead: 'Published events appear on the public Events page straight away.', table: 'events', order: 'starts_on.desc',
      search: ['title', 'location'], searchHint: 'Search by title or location', folder: 'events', slug: true,
      cols: [
        { label: 'Event', render: (r) => `<span class="strong">${esc(r.title)}</span>` },
        { label: 'Date', render: (r) => esc(fmtDay(r.starts_on) + (r.ends_on && r.ends_on !== r.starts_on ? ' – ' + fmtDay(r.ends_on) : '')) },
        { label: 'Location', render: (r) => esc(r.location || '—') },
        { label: 'Status', render: publishBadge },
      ],
      fields: [
        { k: 'title', l: 'Title', t: 'text', req: 1, max: 200 },
        { k: 'starts_on', l: 'Start date', t: 'date', req: 1 }, { k: 'ends_on', l: 'End date (optional)', t: 'date' },
        { k: 'location', l: 'Location', t: 'text', max: 200 },
        { k: 'description', l: 'Description', t: 'textarea', max: 4000 },
        { k: 'image_url', l: 'Event image', t: 'image' },
        { k: 'registration_open', l: 'Accepting registrations', t: 'checkbox', def: true },
        { k: 'is_published', l: 'Show on the public website', t: 'publish' },
      ],
      extraActions: (r) => (isAdmin() ? `<a class="btn sm" href="/admin/registrations?event=${esc(r.id)}" data-link>Registrations</a>` : ''),
    },
    stories: {
      title: 'Stories from afar', singular: 'story', lead: 'Write, preview and publish stories.', table: 'stories', order: 'published_at.desc.nullslast,created_at.desc',
      search: ['title', 'author', 'summary'], searchHint: 'Search by title or author', folder: 'stories', slug: true, preview: true,
      cols: [
        { label: 'Story', render: (r) => `<span class="strong">${esc(r.title)}</span>` },
        { label: 'Author', render: (r) => esc(r.author || '—') },
        { label: 'Publication date', render: (r) => esc(fmtDay(r.published_at) || '—') },
        { label: 'Status', render: publishBadge },
      ],
      fields: [
        { k: 'title', l: 'Title', t: 'text', req: 1, max: 200 },
        { k: 'author', l: 'Author', t: 'text', max: 200 },
        { k: 'summary', l: 'Short description', t: 'textarea', max: 600, hint: 'Shown on story cards.', rows: 3 },
        { k: 'body', l: 'Story', t: 'textarea', max: 30000, rows: 12, hint: 'Leave a blank line between paragraphs.' },
        { k: 'image_url', l: 'Featured image', t: 'image' },
        { k: 'published_at', l: 'Publication date', t: 'datetime', hint: 'Leave empty to use the moment you publish.' },
        { k: 'is_published', l: 'Show on the public website', t: 'publish' },
      ],
    },
    opportunities: {
      title: 'Opportunities', singular: 'opportunity', lead: 'Scholarships, jobs, internships, volunteering and more.', table: 'opportunities', order: 'created_at.desc',
      search: ['title', 'category', 'description'], searchHint: 'Search opportunities', folder: 'opportunities',
      cols: [
        { label: 'Opportunity', render: (r) => `<span class="strong">${esc(r.title)}</span>` },
        { label: 'Category', render: (r) => esc(r.category || '—') },
        { label: 'Closes', render: (r) => esc(fmtDay(r.expires_on) || 'No closing date') },
        { label: 'Status', render: publishBadge },
      ],
      fields: [
        { k: 'title', l: 'Title', t: 'text', req: 1, max: 200 },
        { k: 'category', l: 'Category', t: 'text', max: 100, list: ['Scholarship', 'Job', 'Internship', 'Volunteering', 'Training', 'Business', 'Creative'], hint: 'Visitors filter the public page by this.' },
        { k: 'description', l: 'Description', t: 'textarea', max: 4000 },
        { k: 'source_url', l: 'Link to the opportunity', t: 'url', req: 1, max: 500 },
        { k: 'expires_on', l: 'Closing date', t: 'date', hint: 'It disappears from the public page after this date.' },
        { k: 'image_url', l: 'Image (optional)', t: 'image' },
        { k: 'is_published', l: 'Show on the public website', t: 'publish' },
      ],
    },
    content: {
      title: 'Site content', singular: 'content block', lead: 'Homepage text, featured sections, announcements and updates.', table: 'site_content', order: 'section.asc,sort_order.asc,created_at.desc',
      search: ['title', 'body'], searchHint: 'Search content', folder: 'content', noDates: true,
      cols: [
        { label: 'Title', render: (r) => `<span class="strong">${esc(r.title)}</span>` },
        { label: 'Section', render: (r) => esc((SECTIONS.find((s) => s[0] === r.section) || [0, r.section])[1]) },
        { label: 'Order', render: (r) => esc(r.sort_order) },
        { label: 'Status', render: publishBadge },
      ],
      fields: [
        { k: 'section', l: 'Section', t: 'select', req: 1, opts: SECTIONS },
        { k: 'title', l: 'Title', t: 'text', req: 1, max: 200 },
        { k: 'body', l: 'Text', t: 'textarea', max: 8000, rows: 6 },
        { k: 'link_url', l: 'Link (optional)', t: 'text', max: 500, hint: 'A full web address, or a page on this site such as /events.' },
        { k: 'image_url', l: 'Image (optional)', t: 'image' },
        { k: 'sort_order', l: 'Display order', t: 'number', def: 0, hint: 'Lower numbers come first.' },
        { k: 'is_published', l: 'Show on the public website', t: 'publish' },
      ],
    },
  };

  function contentConfig(key) {
    const d = CONTENT[key];
    return {
      title: d.title, lead: d.lead, table: d.table, order: d.order, search: d.search, searchHint: d.searchHint, cols: d.cols, dates: false,
      statusOptions: [['published', 'Published'], ['draft', 'Draft']], allLabel: 'All', statusQuery: (s) => `is_published=eq.${s === 'published'}`,
      headerActions: `<button class="btn gold" data-new>New ${esc(d.singular)}</button>`,
      emptyTitle: `No ${d.title.toLowerCase()} yet`, emptyText: `Create your first ${d.singular} to get started.`,
      emptyAction: `<button class="btn primary" data-new>New ${esc(d.singular)}</button>`,
      actions: (r) => `${d.extraActions ? d.extraActions(r) : ''}<button class="btn sm" data-act="edit">Edit</button><button class="btn sm" data-act="toggle">${r.is_published ? 'Unpublish' : 'Publish'}</button><button class="btn sm danger" data-act="delete">Delete</button>`,
      onOpen: (row, reload) => openForm(d, row, reload),
      onAction: async (a, row, reload) => {
        if (a === 'edit') return openForm(d, row, reload);
        if (a === 'toggle') {
          const body = { is_published: !row.is_published };
          if (!row.is_published && 'published_at' in row && !row.published_at) body.published_at = new Date().toISOString();
          try { await rest(d.table, { method: 'PATCH', q: `id=eq.${encodeURIComponent(row.id)}`, body }); toast(row.is_published ? 'Unpublished' : 'Published'); reload(); } catch (e) { toast(e.message, true); }
        }
        if (a === 'delete') {
          if (!(await confirmDialog({ title: `Delete this ${d.singular}?`, text: `"${row.title}" will be removed from the website and can't be recovered.` }))) return;
          try { await rest(d.table, { method: 'DELETE', q: `id=eq.${encodeURIComponent(row.id)}` }); toast('Deleted'); reload(); } catch (e) { toast(e.message, true); }
        }
      },
      wire: (ctx) => {
        ctx.main.querySelectorAll('[data-new]').forEach((b) => b.addEventListener('click', () => openForm(d, null, ctx.load)));
        ctx.main.addEventListener('click', (e) => { const b = e.target.closest('#results [data-new]'); if (b) openForm(d, null, ctx.load); });
        if (ctx.params.get('new') === '1') openForm(d, null, ctx.load);
      },
    };
  }

  function fieldHTML(f, v) {
    const id = 'f_' + f.k;
    const hint = f.hint ? `<span class="hint">${esc(f.hint)}</span>` : '';
    const req = f.req ? ' required' : '';
    const max = f.max ? ` maxlength="${f.max}"` : '';
    const err = `<span class="err" data-err="${f.k}" hidden></span>`;
    switch (f.t) {
      case 'textarea': return `<div class="field"><label for="${id}">${esc(f.l)}</label><textarea id="${id}" name="${f.k}" rows="${f.rows || 5}"${max}${req}>${esc(v)}</textarea>${hint}${err}</div>`;
      case 'select': return `<div class="field"><label for="${id}">${esc(f.l)}</label><select id="${id}" name="${f.k}"${req}>${f.opts.map((o) => `<option value="${esc(o[0])}"${v === o[0] ? ' selected' : ''}>${esc(o[1])}</option>`).join('')}</select>${err}</div>`;
      case 'checkbox': return `<div class="field"><label class="check"><input type="checkbox" id="${id}" name="${f.k}"${v ? ' checked' : ''}> ${esc(f.l)}</label></div>`;
      case 'publish': return `<div class="field"><label class="check"><input type="checkbox" id="${id}" name="${f.k}"${v ? ' checked' : ''}> ${esc(f.l)}</label><span class="hint">Leave this off to save as a draft that visitors can't see.</span></div>`;
      case 'image': return `<div class="field imgfield"><span class="lbl">${esc(f.l)}</span>${v ? `<img class="thumb" src="${esc(v)}" alt="">` : ''}<input type="hidden" name="${f.k}" value="${esc(v)}"><input type="file" id="${id}" accept="image/jpeg,image/png,image/webp,image/gif" data-upload="${f.k}"><span class="hint">JPG, PNG, WebP or GIF, up to 5 MB.${v ? ' Choose a new file to replace it, or <button class="linkbtn" type="button" data-removeimg="' + f.k + '">remove the image</button>.' : ''}</span>${err}</div>`;
      case 'datetime': return `<div class="field"><label for="${id}">${esc(f.l)}</label><input id="${id}" name="${f.k}" type="datetime-local" value="${esc(toLocalInput(v))}">${hint}${err}</div>`;
      default: return `<div class="field"><label for="${id}">${esc(f.l)}</label><input id="${id}" name="${f.k}" type="${f.t}" value="${esc(v)}"${max}${req}${f.t === 'number' ? ' step="1"' : ''}${f.list ? ` list="dl_${f.k}"` : ''}>${f.list ? `<datalist id="dl_${f.k}">${f.list.map((x) => `<option value="${esc(x)}">`).join('')}</datalist>` : ''}${hint}${err}</div>`;
    }
  }

  function openForm(d, row, reload) {
    const isNew = !row;
    const val = (f) => (row && row[f.k] != null ? row[f.k] : f.def != null ? f.def : f.t === 'checkbox' || f.t === 'publish' ? false : '');
    const o = overlay(`<div class="dialog" role="dialog" aria-modal="true" aria-labelledby="ft"><div class="dhead"><h2 id="ft">${isNew ? 'New' : 'Edit'} ${esc(d.singular)}</h2><button class="x" data-close aria-label="Close">×</button></div>
      <form novalidate>${d.fields.map((f) => fieldHTML(f, val(f))).join('')}
      <div class="btnrow"><button class="btn primary" type="submit">${isNew ? 'Create' : 'Save changes'}</button>${d.preview ? '<button class="btn" type="button" data-preview>Preview</button>' : ''}<button class="btn" type="button" data-close>Cancel</button></div></form></div>`, { center: true });
    const el = o.el;
    const form = el.querySelector('form');
    el.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', o.close));

    form.addEventListener('change', async (e) => {
      const inp = e.target.closest('[data-upload]');
      if (!inp || !inp.files[0]) return;
      const k = inp.dataset.upload;
      inp.disabled = true;
      try {
        const url = await uploadImage(inp.files[0], d.folder);
        form.elements[k].value = url;
        let th = inp.parentElement.querySelector('.thumb');
        if (!th) { th = document.createElement('img'); th.className = 'thumb'; th.alt = ''; inp.parentElement.insertBefore(th, inp.parentElement.querySelector('input[type=hidden]')); }
        th.src = url;
        toast('Image uploaded');
      } catch (err) { toast(err.message, true); inp.value = ''; }
      inp.disabled = false;
    });
    form.addEventListener('click', (e) => {
      const rm = e.target.closest('[data-removeimg]');
      if (!rm) return;
      form.elements[rm.dataset.removeimg].value = '';
      const th = form.querySelector('.thumb'); if (th) th.remove();
    });

    function collect() {
      const out = {}; const errs = {};
      d.fields.forEach((f) => {
        const el2 = form.elements[f.k];
        let v;
        if (f.t === 'checkbox' || f.t === 'publish') v = !!el2.checked;
        else if (f.t === 'number') { v = el2.value === '' ? 0 : parseInt(el2.value, 10); if (!Number.isFinite(v)) errs[f.k] = 'Enter a whole number.'; }
        else if (f.t === 'datetime') v = el2.value ? new Date(el2.value).toISOString() : null;
        else { v = clean(el2.value, f.max || 500); if (v === '') v = null; }
        if (f.req && (v === null || v === '')) errs[f.k] = `${f.l} is required.`;
        if (f.t === 'url' && v && !/^https?:\/\/[^\s]+$/i.test(v)) errs[f.k] = 'Enter a full web address starting with https://';
        if (f.k === 'link_url' && v && !/^(https?:\/\/[^\s]+|\/[^\s]*)$/i.test(v)) errs[f.k] = 'Enter a full web address or a page such as /events.';
        out[f.k] = v;
      });
      if (out.starts_on && out.ends_on && out.ends_on < out.starts_on) errs.ends_on = 'The end date must be on or after the start date.';
      return { out, errs };
    }
    function showErrs(errs) {
      form.querySelectorAll('[data-err]').forEach((s) => { const m = errs[s.dataset.err]; s.textContent = m || ''; s.hidden = !m; });
      const first = Object.keys(errs)[0];
      if (first && form.elements[first]) form.elements[first].focus();
    }

    const prev = form.querySelector('[data-preview]');
    if (prev) prev.addEventListener('click', () => {
      const { out } = collect();
      const paras = String(out.body || '').split(/\n{2,}/).filter(Boolean).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
      const po = overlay(`<div class="dialog" role="dialog" aria-modal="true" aria-label="Story preview"><div class="dhead"><h2>Preview</h2><button class="x" data-close aria-label="Close preview">×</button></div>
        <article class="preview-story">${out.image_url ? `<img src="${esc(out.image_url)}" alt="">` : ''}<h2>${esc(out.title || 'Untitled story')}</h2>
        <div class="meta">${esc(out.author || '')}${out.author ? ' · ' : ''}${esc(fmtDay(out.published_at || new Date().toISOString()))} · ${out.is_published ? 'Will be published' : 'Draft'}</div>
        ${out.summary ? `<p class="lead">${esc(out.summary)}</p>` : ''}${paras || '<p class="meta">The story text is empty.</p>'}</article></div>`, { center: true });
      po.el.querySelector('[data-close]').addEventListener('click', po.close);
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const { out, errs } = collect();
      showErrs(errs);
      if (Object.keys(errs).length) return;
      const btn = form.querySelector('button[type=submit]');
      btn.disabled = true; btn.textContent = 'Saving…';
      if (out.is_published && (d.table === 'stories' || d.table === 'events')) {
        if (d.table === 'stories') out.published_at = out.published_at || new Date().toISOString();
        else if (!row || !row.published_at) out.published_at = new Date().toISOString();
      }
      try {
        if (isNew) {
          const body = { ...out, created_by: session.user.id };
          if (d.slug) body.slug = slugify(out.title);
          try { await rest(d.table, { method: 'POST', body, prefer: 'return=minimal' }); } catch (err) {
            if (d.slug && /already exists/.test(err.message)) { body.slug = slugify(out.title); await rest(d.table, { method: 'POST', body, prefer: 'return=minimal' }); } else throw err;
          }
        } else {
          const { data } = await rest(d.table, { method: 'PATCH', q: `id=eq.${encodeURIComponent(row.id)}`, body: out, prefer: 'return=representation' });
          if (!data || !data[0]) throw new Error("That change wasn't saved. You may not have permission.");
        }
        o.close();
        toast(isNew ? `${label(d.singular)} created` : 'Changes saved');
        reload();
      } catch (err) {
        btn.disabled = false; btn.textContent = isNew ? 'Create' : 'Save changes';
        toast(err.message, true);
      }
    });
  }

  ['events', 'stories', 'opportunities', 'content'].forEach((key) => {
    VIEWS[key] = { skeleton: SKEL_TABLE, run: (main, my) => listView(main, contentConfig(key), my) };
  });

  /* ---------- newsletter ---------- */
  const csvCell = (v) => { let s = v == null ? '' : String(v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  VIEWS.newsletter = {
    admin: true, skeleton: SKEL_TABLE,
    run: (main, my) => listView(main, {
      title: 'Newsletter subscribers', lead: 'Manage subscribers and send campaigns to people who gave consent.', table: 'newsletter_subscribers', order: 'created_at.desc',
      search: ['email', 'name'], searchHint: 'Search by email or name', dates: true,
      statusOptions: [['subscribed', 'Subscribed'], ['unsubscribed', 'Unsubscribed']], allLabel: 'All subscribers', statusQuery: (s) => `status=eq.${s}`,
      headerActions: '<button class="btn" data-compose>New campaign</button><button class="btn gold" data-export>Export CSV</button>',
      emptyTitle: 'No subscribers yet', emptyText: 'People who sign up on the Get involved page will appear here.',
      cols: [
        { label: 'Email', render: (r) => `<span class="strong">${esc(r.email)}</span>` },
        { label: 'Name', render: (r) => esc(r.name || '—') },
        { label: 'Status', render: (r) => badge(r.status) },
        { label: 'Subscribed', render: (r) => esc(fmtDay(r.subscribed_at)) },
      ],
      actions: (r) => `<button class="btn sm" data-act="toggle">${r.status === 'subscribed' ? 'Unsubscribe' : 'Resubscribe'}</button><button class="btn sm danger" data-act="delete">Delete</button>`,
      onAction: async (a, row, reload) => {
        try {
          if (a === 'toggle') {
            const sub = row.status !== 'subscribed';
            await rest('newsletter_subscribers', { method: 'PATCH', q: `id=eq.${encodeURIComponent(row.id)}`, body: { status: sub ? 'subscribed' : 'unsubscribed', unsubscribed_at: sub ? null : new Date().toISOString() } });
            toast(sub ? 'Resubscribed' : 'Unsubscribed'); reload();
          } else if (a === 'delete') {
            if (!(await confirmDialog({ title: 'Delete this subscriber?', text: `${row.email} will be removed from the list.` }))) return;
            await rest('newsletter_subscribers', { method: 'DELETE', q: `id=eq.${encodeURIComponent(row.id)}` });
            toast('Deleted'); reload();
          }
        } catch (e) { toast(e.message, true); }
      },
      wire: (ctx) => {
        ctx.main.querySelector('[data-compose]').addEventListener('click', () => {
          const o = overlay(`<div class="dialog" role="dialog" aria-modal="true" aria-labelledby="newsletter-title"><h2 id="newsletter-title">Send newsletter campaign</h2><p>Only active subscribers with recorded consent will receive this campaign. A signed unsubscribe link is added automatically.</p><form class="form" data-campaign-form><label><span>Subject</span><input name="subject" maxlength="180" required></label><label><span>Message</span><textarea name="message" rows="9" maxlength="8000" required></textarea></label><div class="btnrow"><button class="btn primary" type="submit">Send campaign</button><button class="btn" type="button" data-cancel>Cancel</button></div><p class="form-note" data-campaign-status role="status"></p></form></div>`, { center: true });
          o.el.querySelector('[data-cancel]').addEventListener('click', () => o.close());
          o.el.querySelector('[data-campaign-form]').addEventListener('submit', async (event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const button = form.querySelector('button[type="submit"]');
            const status = form.querySelector('[data-campaign-status]');
            const subject = clean(form.elements.subject.value, 180);
            const message = clean(form.elements.message.value, 8000);
            if (!subject || !message) return;
            button.disabled = true; button.textContent = 'Sending…'; status.textContent = 'Preparing the consented audience…';
            try {
              const t = await token();
              const response = await fetch('/api/newsletter-send', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t }, body: JSON.stringify({ subject, message, campaignId: crypto.randomUUID() }) });
              let result = {};
              try { result = await response.json(); } catch {}
              if (!response.ok) throw new Error(result.error === 'audience_empty' ? 'There are no consented subscribers to email.' : result.error === 'newsletter_not_configured' ? 'Newsletter delivery is not configured in Vercel.' : result.error || 'The campaign could not be sent.');
              toast(`Campaign sent to ${result.accepted} subscriber${result.accepted === 1 ? '' : 's'}.`); o.close();
            } catch (error) { status.textContent = error.message; toast(error.message, true); button.disabled = false; button.textContent = 'Send campaign'; }
          });
        });
        ctx.main.querySelector('[data-export]').addEventListener('click', async (e) => {
          const btn = e.currentTarget; btn.disabled = true; btn.textContent = 'Preparing…';
          try {
            const all = [];
            for (let off = 0; off < 50000; off += 1000) {
              const { data } = await rest('newsletter_subscribers', { q: ctx.buildQuery(1000, off) });
              all.push(...(data || []));
              if (!data || data.length < 1000) break;
            }
            const lines = [['Email', 'Name', 'Status', 'Consent', 'Subscribed', 'Unsubscribed'].map(csvCell).join(',')];
            all.forEach((r) => lines.push([r.email, r.name, r.status, r.consent ? 'yes' : 'no', r.subscribed_at, r.unsubscribed_at].map(csvCell).join(',')));
            const url = URL.createObjectURL(new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
            const a = document.createElement('a'); a.href = url; a.download = `homeafar-newsletter-${today()}.csv`; document.body.appendChild(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 2000);
            toast(`Exported ${all.length} subscriber${all.length === 1 ? '' : 's'}`);
          } catch (err) { toast(err.message, true); }
          btn.disabled = false; btn.textContent = 'Export CSV';
        });
      },
    }, my),
  };

  /* ---------- activity log ---------- */
  VIEWS.activity = {
    admin: true, skeleton: SKEL_TABLE,
    run: (main, my) => listView(main, {
      title: 'Activity log', lead: 'Changes admins have made. Entries cannot be edited or deleted.', table: 'admin_activity_logs', order: 'created_at.desc',
      search: ['actor_email', 'summary', 'table_name'], searchHint: 'Search by person or item', dates: true,
      statusOptions: [['INSERT', 'Created'], ['UPDATE', 'Updated'], ['DELETE', 'Deleted']], allLabel: 'All actions', statusQuery: (s) => `action=eq.${s}`,
      emptyTitle: 'No activity yet', emptyText: 'Admin actions will be recorded here.',
      cols: [
        { label: 'When', render: (r) => esc(fmtDT(r.created_at)) },
        { label: 'Who', render: (r) => esc(r.actor_email || 'Unknown') },
        { label: 'Action', render: (r) => esc({ INSERT: 'Created', UPDATE: 'Updated', DELETE: 'Deleted' }[r.action] || r.action) },
        { label: 'Item', render: (r) => `${esc(r.table_name.replace(/_/g, ' '))}${r.summary ? ': ' + esc(r.summary) : ''}` },
        { label: 'Change', render: (r) => esc(Object.entries(r.details || {}).map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v.from} → ${v.to}`).join('; ') || '—') },
      ],
    }, my),
  };

  /* ---------- dashboard ---------- */
  const STAT_SKEL = '<div class="page-head"><div><span class="skel" style="height:38px;width:240px"></span></div></div><div class="stats">' + '<span class="skel card-s"></span>'.repeat(8) + '</div>';
  VIEWS[''] = {
    skeleton: STAT_SKEL,
    async run(main, my) {
      const admin = isAdmin();
      const T = today();
      const jobs = {
        events: countOf('events', `is_published=eq.true&starts_on=gte.${T}`),
        stories: countOf('stories', 'is_published=eq.true'),
        opps: countOf('opportunities', 'is_published=eq.true'),
        drafts: Promise.all(['events', 'stories', 'opportunities', 'site_content'].map((t) => countOf(t, 'is_published=eq.false'))).then((a) => a.reduce((x, y) => x + y, 0)),
      };
      if (admin) {
        Object.assign(jobs, {
          msgs: countOf('contact_messages'), unread: countOf('contact_messages', 'is_read=eq.false'),
          mem: countOf('membership_applications'), vol: countOf('volunteer_applications'), par: countOf('partnership_enquiries'),
          subs: countOf('newsletter_subscribers', 'status=eq.subscribed'),
          memBy: statusCounts('membership_applications', ['pending', 'approved', 'rejected']),
          volBy: statusCounts('volunteer_applications', ['pending', 'approved', 'rejected']),
          parBy: statusCounts('partnership_enquiries', ['new', 'in_review', 'accepted', 'declined']),
          latest: rest('contact_messages', { q: 'select=id,name,email,category,is_read,created_at&order=created_at.desc&limit=5' }).then((r) => r.data),
          activity: rest('admin_activity_logs', { q: 'select=*&order=created_at.desc&limit=8' }).then((r) => r.data),
        });
      }
      const keys = Object.keys(jobs);
      const settled = await Promise.allSettled(keys.map((k) => jobs[k]));
      if (stale(my)) return;
      const R = {}; keys.forEach((k, i) => { R[k] = settled[i].status === 'fulfilled' ? settled[i].value : null; });
      const n = (k) => (R[k] == null ? '–' : R[k]);
      const stat = (href, num, lab, sub) => `<a class="stat" href="${href}" data-link><div class="n">${esc(num)}</div><div class="l">${esc(lab)}</div>${sub ? `<div class="s">${esc(sub)}</div>` : ''}</a>`;
      const pend = (by) => (by ? `${by.pending || by.new || 0} waiting for review` : '');
      const cards = admin ? [
        stat('/admin/messages', n('msgs'), 'Contact messages', 'All time'),
        stat('/admin/messages?status=unread', n('unread'), 'Unread messages', 'Need a reply'),
        stat('/admin/membership', n('mem'), 'Membership applications', pend(R.memBy)),
        stat('/admin/volunteers', n('vol'), 'Volunteer applications', pend(R.volBy)),
        stat('/admin/partnerships', n('par'), 'Partnership enquiries', pend(R.parBy)),
        stat('/admin/events', n('events'), 'Upcoming events', 'Published'),
        stat('/admin/stories', n('stories'), 'Published stories', ''),
        stat('/admin/events?status=draft', n('drafts'), 'Drafts to publish', 'Events, stories and more'),
        stat('/admin/newsletter?status=subscribed', n('subs'), 'Newsletter subscribers', 'Subscribed'),
      ] : [
        stat('/admin/events', n('events'), 'Upcoming events', 'Published'),
        stat('/admin/stories', n('stories'), 'Published stories', ''),
        stat('/admin/opportunities', n('opps'), 'Open opportunities', 'Published'),
        stat('/admin/events?status=draft', n('drafts'), 'Drafts to publish', 'Events, stories and more'),
      ];
      const meter = (title, by, defs, href) => {
        if (!by) return '';
        const total = defs.reduce((s, x) => s + (by[x[0]] || 0), 0);
        return `<div style="margin-bottom:18px"><a href="${href}" data-link><b>${esc(title)}</b></a>
          <div class="meter" role="img" aria-label="${esc(title)}: ${defs.map((x) => `${by[x[0]] || 0} ${x[1]}`).join(', ')}">${defs.map((x) => `<i style="width:${total ? ((by[x[0]] || 0) / total) * 100 : 0}%;background:${x[2]}"></i>`).join('')}</div>
          <div class="legend">${defs.map((x) => `<span><span class="dot" style="background:${x[2]}"></span><b>${by[x[0]] || 0}</b> ${esc(x[1])}</span>`).join('')}</div></div>`;
      };
      const C = { w: '#C99A33', g: '#34423A', r: '#B66548', n: '#9a8a7c' };
      const accessNotice = !admin ? '<div class="banner" role="status">Your account is an Editor. The inbox, applications, registrations, newsletter and activity log require an Admin role.</div>' : '';
      main.innerHTML = `${accessNotice}<div class="page-head"><div><h1>Welcome${profile.full_name ? ', ' + esc(profile.full_name.split(' ')[0]) : ''}</h1><p>Here's what's happening at HomeAFar.</p></div>
        ${admin ? '<form id="gs" class="toolbar" style="margin:0" role="search"><label class="sr" for="gq">Search messages</label><input id="gq" type="search" placeholder="Search messages by name, email or subject" maxlength="100" style="min-width:260px"><button class="btn primary" type="submit">Search</button></form>' : ''}</div>
        <div class="stats">${cards.join('')}</div>
        ${admin ? `<div class="cols"><section class="card"><h3 style="margin-bottom:6px">Latest messages</h3>
            ${R.latest && R.latest.length ? `<ul class="list">${R.latest.map((m) => `<li><span><a href="/admin/messages?q=${encodeURIComponent(m.email)}" data-link>${esc(m.name)}</a> ${m.is_read ? '' : badge('unread', 'Unread')}<div class="sub">${esc(m.category || m.email)}</div></span><span class="sub">${esc(fmtDT(m.created_at))}</span></li>`).join('')}</ul>` : '<p class="sub" style="margin-top:10px">No messages yet.</p>'}</section>
          <section class="card"><h3 style="margin-bottom:12px">Applications</h3>
            ${meter('Membership', R.memBy, [['pending', 'Pending', C.w], ['approved', 'Approved', C.g], ['rejected', 'Rejected', C.r]], '/admin/membership')}
            ${meter('Volunteers', R.volBy, [['pending', 'Pending', C.w], ['approved', 'Approved', C.g], ['rejected', 'Rejected', C.r]], '/admin/volunteers')}
            ${meter('Partnerships', R.parBy, [['new', 'New', C.w], ['in_review', 'In review', C.n], ['accepted', 'Accepted', C.g], ['declined', 'Declined', C.r]], '/admin/partnerships')}</section></div>` : ''}
        <div class="cols"><section class="card"><h3 style="margin-bottom:12px">Quick actions</h3><div class="quick">
            <a class="btn gold" href="/admin/events?new=1" data-link>New event</a><a class="btn gold" href="/admin/stories?new=1" data-link>New story</a><a class="btn gold" href="/admin/opportunities?new=1" data-link>New opportunity</a>
            ${admin ? '<a class="btn" href="/admin/messages?status=unread" data-link>Unread messages</a><a class="btn" href="/admin/newsletter" data-link>Export subscribers</a>' : '<a class="btn" href="/admin/content" data-link>Edit site content</a>'}</div></section>
          ${admin ? `<section class="card"><h3 style="margin-bottom:6px">Recent activity</h3>${R.activity && R.activity.length ? `<ul class="list">${R.activity.map((a) => `<li><span>${esc(a.actor_email || 'Someone')} ${esc({ INSERT: 'created', UPDATE: 'updated', DELETE: 'deleted' }[a.action] || a.action)} ${esc(a.table_name.replace(/_/g, ' '))}${a.summary ? ': ' + esc(a.summary) : ''}</span><span class="sub">${esc(fmtDT(a.created_at))}</span></li>`).join('')}</ul><p style="margin:10px 0 0"><a href="/admin/activity" data-link>See all activity</a></p>` : '<p class="sub" style="margin-top:10px">Nothing yet. Changes you make will show up here.</p>'}</section>` : ''}</div>`;
      const gs = main.querySelector('#gs');
      if (gs) gs.addEventListener('submit', (e) => { e.preventDefault(); const q = clean(main.querySelector('#gq').value, 100); navigate('/admin/messages' + (q ? '?q=' + encodeURIComponent(q) : '')); });
    },
  };
  async function statusCounts(table, list) {
    const res = await Promise.all(list.map((s) => countOf(table, `status=eq.${s}`)));
    const out = {}; list.forEach((s, i) => { out[s] = res[i]; });
    return out;
  }

  /* ---------- boot ---------- */
  async function boot() {
    try {
      const r = await fetch('/api/config', { cache: 'no-store' });
      const j = await r.json();
      if (!r.ok || !j.url || !j.anonKey) throw new Error('not configured');
      cfg = j;
    } catch {
      $app.innerHTML = '<div class="login"><div class="card"><h1>Almost ready</h1><p class="sub">The admin dashboard needs its Supabase settings. Add <b>SUPABASE_URL</b> and <b>SUPABASE_ANON_KEY</b> in the Vercel environment variables, then redeploy. See docs/ADMIN_SETUP.md.</p></div></div>';
      return;
    }
    loadSession();
    render();
  }
  boot();
})();
