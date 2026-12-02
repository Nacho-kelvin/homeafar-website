/* HomeAFar destination pages: menu, section navigation and the travel enquiry form.
   Plain JavaScript, no dependencies. Loaded with `defer` only on /tourism-to-africa/<country>.
   Edit this file, then run: node scripts/build-destinations.mjs */
(function () {
  'use strict';
  var d = document, w = window;
  var $ = function (s, r) { return (r || d).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || d).querySelectorAll(s)); };
  var reduce = w.matchMedia && w.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---- site header: menu button, scrolled shadow, back-to-top (same classes the other pages use) ---- */
  var header = $('.header'), burger = $('.burger'), menu = $('#menu'), totop = $('.totop');
  function setMenu(open) {
    if (!burger || !menu) return;
    burger.setAttribute('aria-expanded', open ? 'true' : 'false');
    burger.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    menu.classList.toggle('open', open);
    d.documentElement.style.overflow = open ? 'hidden' : '';
  }
  if (burger) {
    burger.addEventListener('click', function () { setMenu(burger.getAttribute('aria-expanded') !== 'true'); });
    d.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && burger.getAttribute('aria-expanded') === 'true') { setMenu(false); burger.focus(); }
    });
    w.addEventListener('resize', function () { if (w.innerWidth >= 1200) setMenu(false); });
    if (menu) menu.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('a')) setMenu(false); });
  }
  var ticking = false;
  function onScroll() {
    if (ticking) return;
    ticking = true;
    w.requestAnimationFrame(function () {
      ticking = false;
      var y = w.pageYOffset || 0;
      if (header) header.classList.toggle('scrolled', y > 8);
      if (totop) { totop.classList.toggle('show', y > 700); totop.tabIndex = y > 700 ? 0 : -1; }
    });
  }
  w.addEventListener('scroll', onScroll, { passive: true });
  onScroll();
  if (totop) totop.addEventListener('click', function () { w.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' }); });

  /* ---- section navigation: highlight the section being read ---- */
  var links = $$('.dnav a[href^="#"]').filter(function (a) { return a.className.indexOf('dnav-cta') < 0; });
  if (links.length && 'IntersectionObserver' in w) {
    var byId = {};
    links.forEach(function (a) { byId[a.getAttribute('href').slice(1)] = a; });
    var current = null;
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        var a = byId[en.target.id];
        if (!a || a === current) return;
        if (current) current.removeAttribute('aria-current');
        a.setAttribute('aria-current', 'true');
        current = a;
        var list = a.parentNode.parentNode;
        if (list.scrollWidth > list.clientWidth) {
          /* position of the link inside the scrolling list (offsetLeft is measured from the sticky bar, not the list) */
          var x = a.getBoundingClientRect().left - list.getBoundingClientRect().left + list.scrollLeft;
          list.scrollTo({ left: Math.max(0, x - 40), behavior: reduce ? 'auto' : 'smooth' });
        }
      });
    }, { rootMargin: '-30% 0px -60% 0px' });
    Object.keys(byId).forEach(function (id) { var s = d.getElementById(id); if (s) io.observe(s); });
  }
  /* fade the edges of the section bar while there is more to scroll to */
  var bar = $('.dnav'), barList = bar && $('ul', bar);
  if (bar && barList) {
    var fade = function () {
      var max = barList.scrollWidth - barList.clientWidth, x = barList.scrollLeft;
      bar.classList.toggle('fade-l', max > 2 && x > 4);
      bar.classList.toggle('fade-r', max > 2 && x < max - 4);
    };
    barList.addEventListener('scroll', fade, { passive: true });
    w.addEventListener('resize', fade);
    fade();
  }
  /* in-page links should respect reduced motion */
  if (reduce) d.documentElement.style.scrollBehavior = 'auto';

  /* ---- enquiry form ---- */
  var form = $('#enquiry-form');
  if (!form) return;
  var startedAt = Date.now();
  var errBox = $('#enq-error'), thanks = $('#enq-thanks'), btn = $('button[type=submit]', form);
  var today = new Date(); today.setMinutes(today.getMinutes() - today.getTimezoneOffset());
  var iso = today.toISOString().slice(0, 10);
  $('#enq-from').min = iso; $('#enq-to').min = iso;

  /* "Explore Kenyan coffee experiences" and ?experience=... pre-select the matching experience */
  function preselect(value) {
    $$('input[name=experiences]', form).forEach(function (c) { if (c.value === value) c.checked = true; });
  }
  $$('a[data-interest]').forEach(function (a) {
    a.addEventListener('click', function () { preselect(a.getAttribute('data-interest')); });
  });
  var qs = /[?&]experience=([^&#]+)/.exec(w.location.search);
  if (qs) preselect(decodeURIComponent(qs[1]));

  function fieldOf(id) { return d.getElementById(id); }
  function showErr(inputId, errId, msg) {
    var el = $('#' + errId);
    el.textContent = msg; el.hidden = false;
    var inp = fieldOf(inputId);
    if (inp) inp.setAttribute('aria-invalid', 'true');
  }
  function clearErrs() {
    $$('.err', form).forEach(function (e) { e.hidden = true; e.textContent = ''; });
    $$('[aria-invalid]', form).forEach(function (i) { i.removeAttribute('aria-invalid'); });
    errBox.hidden = true; errBox.textContent = '';
  }
  function checked(name) { return $$('input[name=' + name + ']:checked', form).map(function (c) { return c.value; }); }
  function validate() {
    var bad = [];
    var name = $('#enq-name').value.trim(), email = $('#enq-email').value.trim(), country = $('#enq-country').value.trim();
    if (!name) bad.push(['enq-name', 'enq-name-e', 'Please enter your full name.']);
    if (!email) bad.push(['enq-email', 'enq-email-e', 'Please enter your email address.']);
    else if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) bad.push(['enq-email', 'enq-email-e', 'Please enter a valid email address, for example name@example.com.']);
    if (!country) bad.push(['enq-country', 'enq-country-e', 'Please tell us your country of residence.']);
    var from = $('#enq-from').value, to = $('#enq-to').value;
    if ((from && !to) || (!from && to)) bad.push([from ? 'enq-to' : 'enq-from', 'enq-dates-e', 'Please give both a start and an end date, or tick “My dates are flexible”.']);
    else if (from && to && to < from) bad.push(['enq-to', 'enq-dates-e', 'The end date must be on or after the start date.']);
    var adults = parseInt($('#enq-adults').value, 10), kids = $('#enq-children').value === '' ? 0 : parseInt($('#enq-children').value, 10);
    if (!(adults >= 1 && adults <= 50)) bad.push(['enq-adults', 'enq-adults-e', 'Please enter between 1 and 50 adults.']);
    if (!(kids >= 0 && kids <= 50)) bad.push(['enq-children', 'enq-children-e', 'Please enter a number from 0 to 50.']);
    if (!checked('destinations').length) bad.push(['enq-d0', 'enq-dest-e', 'Please choose at least one destination, or “Open to suggestions”.']);
    if (!checked('experiences').length) bad.push(['enq-x0', 'enq-exp-e', 'Please choose at least one type of experience.']);
    if (!$('#enq-consent').checked) bad.push(['enq-consent', 'enq-consent-e', 'Please tick the box so we can respond to your enquiry.']);
    return bad;
  }
  /* clear a field's error as soon as it is edited */
  form.addEventListener('input', function (e) {
    var t = e.target; if (t.getAttribute('aria-invalid')) t.removeAttribute('aria-invalid');
  });

  function compose() {
    var v = function (id) { return $('#' + id).value.trim(); };
    var lines = [form.getAttribute('data-country') + ' travel enquiry (from ' + form.getAttribute('data-page') + ')', ''];
    lines.push('Country of residence: ' + v('enq-country'));
    var from = v('enq-from'), to = v('enq-to'), flex = $('#enq-flex').checked;
    lines.push('Travel dates: ' + (from && to ? from + ' to ' + to : 'not given') + (flex ? ' (flexible)' : ''));
    var kids = v('enq-children') || '0';
    lines.push('Travellers: ' + v('enq-adults') + ' adult(s), ' + kids + ' child(ren)');
    lines.push('Destinations: ' + checked('destinations').join(', '));
    lines.push('Type of experience: ' + checked('experiences').map(function (x) { var l = $('input[value="' + x + '"]', form); return l ? l.parentNode.textContent.trim() : x; }).join(', '));
    lines.push('Estimated budget (indicative, EUR): ' + (v('enq-budget') || 'not given'));
    lines.push('Additional details: ' + (v('enq-details') || 'none'));
    return lines.join('\n');
  }

  function finish(ok) {
    form.hidden = ok; thanks.hidden = !ok;
    if (ok) {
      $('#enq-thanks-msg').textContent = form.getAttribute('data-confirmation');
      thanks.focus();
      if (thanks.scrollIntoView) thanks.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
    }
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    clearErrs();
    var bad = validate();
    if (bad.length) {
      bad.forEach(function (b) { showErr(b[0], b[1], b[2]); });
      errBox.textContent = bad.length === 1 ? 'There is 1 thing to fix before we can send your enquiry.' : 'There are ' + bad.length + ' things to fix before we can send your enquiry.';
      errBox.hidden = false;
      errBox.focus();
      return;
    }
    /* spam guards: a filled hidden field, or a form completed faster than a person could, is quietly dropped */
    if ($('input[name=contact_pref]', form).value || Date.now() - startedAt < 3000) { finish(true); return; }
    btn.disabled = true; btn.setAttribute('aria-busy', 'true');
    var body = new URLSearchParams();
    body.set('form-name', 'contact'); body.set('form_kind', 'contact');
    body.set('name', $('#enq-name').value.trim());
    body.set('email', $('#enq-email').value.trim());
    body.set('category', form.getAttribute('data-country') + ' travel enquiry');
    body.set('message', compose());
    body.set('consent', 'yes');
    fetch('/api/forms', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body.toString() })
      .then(function (r) { if (!r.ok) throw new Error('status ' + r.status); finish(true); })
      .catch(function () {
        errBox.textContent = 'Sorry, we could not send your enquiry just now. Please try again in a moment, or email homeafar26@gmail.com.';
        errBox.hidden = false; errBox.focus();
      })
      .then(function () { btn.disabled = false; btn.removeAttribute('aria-busy'); });
  });
})();
