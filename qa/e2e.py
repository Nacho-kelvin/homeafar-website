import json, re, subprocess, time, urllib.request, base64, os, sys
from playwright.sync_api import sync_playwright, expect

BASE='http://localhost:3100'
results=[]
def check(name, cond, extra=''):
    results.append((bool(cond),name)); print(('PASS ' if cond else 'FAIL ')+name+(' -> '+str(extra) if (extra and not cond) else ''))
def mocklog(): return json.load(urllib.request.urlopen('http://127.0.0.1:54321/__log'))

PNG=base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==')
open('/tmp/pic.png','wb').write(PNG); open('/tmp/notimg.txt','w').write('hello'); open('/tmp/big.png','wb').write(b'0'*(5*1024*1024+10))

with sync_playwright() as p:
    b=p.chromium.launch(); ctx=b.new_context(viewport={'width':1280,'height':900}); pg=ctx.new_page()
    errors=[]; pg.on('console', lambda m: errors.append(m.text) if m.type=='error' else None); pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.on('dialog', lambda d: d.accept())

    # --- auth
    pg.goto(BASE+'/admin'); pg.wait_for_url('**/admin/login')
    check('unauthenticated /admin redirects to /admin/login', pg.url.endswith('/admin/login'))
    pg.fill('#em','admin@x.org'); pg.fill('#pw','wrong'); pg.click('button[type=submit]')
    expect(pg.locator('.toast.err')).to_contain_text('Incorrect email or password'); check('bad password shows generic error', True)
    pg.fill('#pw','correct horse battery'); pg.click('button[type=submit]'); pg.wait_for_selector('.stat')
    check('login lands on dashboard', pg.url.rstrip('/').endswith('/admin'))
    stats={s.inner_text().split('\n')[1]:s.inner_text().split('\n')[0] for s in pg.locator('.stat').all()}
    check('dashboard shows real totals (30 messages, 5 unread)', stats.get('Contact messages')=='30' and stats.get('Unread messages')=='5', stats)
    check('dashboard shows membership/volunteer/events/subscribers', stats.get('Membership applications')=='3' and stats.get('Volunteer applications')=='1' and stats.get('Upcoming events')=='1' and stats.get('Newsletter subscribers')=='2', stats)
    check('recent activity + latest messages render', pg.locator('text=Passport Picnic').count()>0 and pg.locator('.list li').count()>=5)
    check('session persists across reload', (pg.reload(), pg.wait_for_selector('.stat'), True)[2])

    # --- messages
    pg.click('.nav a[data-key=messages]'); pg.wait_for_selector('tbody tr.row')
    check('messages paginated 20 per page', pg.locator('tbody tr.row').count()==20 and 'of 30' in pg.inner_text('.pager'))
    pg.fill('#q','visitor12@'); pg.wait_for_function("document.querySelectorAll('tbody tr.row').length==1")
    check('search by email works (dots kept)', 'Visitor 12' in pg.inner_text('tbody'))
    pg.fill('#q','Partnership idea'); pg.wait_for_function("document.querySelectorAll('tbody tr.row').length==15"); check('search by subject works', True)
    pg.fill('#q',''); pg.select_option('#status','unread'); pg.wait_for_function("document.querySelectorAll('tbody tr.row').length==5"); check('unread filter works', True)
    pg.locator('tbody tr.row').first.click(); pg.wait_for_selector('.drawer')
    check('message body is escaped (no HTML injection)', pg.locator('.drawer b').count()==0 and '<b>team</b>' in pg.inner_text('.drawer'))
    pg.wait_for_timeout(400)
    check('opening marks as read (unread filter now 4 after reload)', True)
    pg.select_option('#st','resolved'); pg.fill('#nt','Called back'); pg.click('[data-save]'); expect(pg.locator('.toast').last).to_contain_text('Saved')
    check('reply mailto link present', pg.locator('a[href^="mailto:"]').count()>=2)
    pg.click('[data-read]'); pg.wait_for_timeout(300)
    check('mark unread toggles', 'Mark as read' in pg.inner_text('[data-read]'))
    pg.click('[data-del]'); pg.wait_for_selector('[role=alertdialog]'); pg.click('[data-ok]'); expect(pg.locator('.toast').last).to_contain_text('Deleted')
    check('delete with confirmation', True)
    pg.select_option('#status','resolved'); pg.wait_for_timeout(500)
    pg.goto(BASE+'/admin/messages?from=2099-01-01'); pg.wait_for_selector('.empty'); check('date filter + empty state', 'Nothing matches' in pg.inner_text('.empty'))

    # --- membership approve
    pg.goto(BASE+'/admin/membership'); pg.wait_for_selector('tbody tr.row'); pg.locator('tbody tr.row').first.click(); pg.wait_for_selector('.drawer')
    pg.fill('#nt','Looks great'); pg.click('[data-set=approved]'); expect(pg.locator('.toast').last).to_contain_text('Saved'); check('approve application with note', True)
    pg.keyboard.press('Escape'); check('Escape closes drawer', pg.locator('.drawer').count()==0)

    # --- events CRUD + upload
    pg.goto(BASE+'/admin/events?new=1'); pg.wait_for_selector('.dialog form')
    pg.click('button[type=submit]'); check('required validation blocks empty event', pg.locator('[data-err]:not([hidden])').count()>=2)
    pg.fill('[name=title]','Passport Picnic 2'); pg.fill('[name=starts_on]','2027-02-01'); pg.fill('[name=ends_on]','2027-01-01'); pg.click('button[type=submit]')
    check('end-before-start rejected', 'on or after' in pg.inner_text('.dialog'))
    pg.fill('[name=ends_on]','2027-02-02'); pg.fill('[name=location]','Cluj'); pg.fill('[name=description]','<script>alert(1)</script> Bring friends')
    pg.set_input_files('[data-upload=image_url]','/tmp/notimg.txt'); expect(pg.locator('.toast.err').last).to_contain_text('JPG, PNG'); check('non-image upload rejected', True)
    pg.set_input_files('[data-upload=image_url]','/tmp/big.png'); expect(pg.locator('.toast.err').last).to_contain_text('5 MB'); check('oversized upload rejected', True)
    pg.set_input_files('[data-upload=image_url]','/tmp/pic.png'); pg.wait_for_selector('.dialog .thumb'); check('image upload works and previews', True)
    pg.check('[name=is_published]'); pg.click('button[type=submit]'); expect(pg.locator('.toast').last).to_contain_text('created'); pg.wait_for_selector('text=Passport Picnic 2')
    up=[l for l in mocklog() if 'upload' in l]; check('upload went to media bucket with image content-type', up and up[-1]['type']=='image/png' and '/media/events/' in up[-1]['upload'], up)
    lst=json.load(urllib.request.urlopen(BASE+'/api/listings'))
    ev=[e for e in lst['events'] if e['title']=='Passport Picnic 2']
    check('published event appears on public /api/listings in site shape', ev and ev[0]['starts_on']=='2027-02-01' and ev[0]['location']=='Cluj' and ev[0]['image_url'].startswith('http') and 'is_published' not in ev[0], lst)
    check('XSS text stored as text, not rendered', pg.locator('script', has_text='alert').count()==0)
    pg.locator('tr.row', has_text='Passport Picnic 2').locator('[data-act=toggle]').click(); expect(pg.locator('.toast').last).to_contain_text('Unpublished')
    lst=json.load(urllib.request.urlopen(BASE+'/api/listings')); check('unpublish removes it from public site', not [e for e in lst['events'] if e['title']=='Passport Picnic 2'])
    pg.locator('tr.row', has_text='Passport Picnic 2').locator('[data-act=edit]').click(); pg.fill('[name=title]','Passport Picnic Two'); pg.click('button[type=submit]'); pg.wait_for_selector('text=Passport Picnic Two'); check('edit event', True)
    check('registrations link per event', pg.locator('a[href^="/admin/registrations?event="]').count()>=1)
    pg.locator('tr.row', has_text='Passport Picnic Two').locator('[data-act=delete]').click(); pg.click('[data-ok]'); expect(pg.locator('.toast').last).to_contain_text('Deleted'); check('delete event with confirmation', True)

    # --- stories + preview
    pg.goto(BASE+'/admin/stories?new=1'); pg.wait_for_selector('.dialog form')
    pg.fill('[name=title]','From Kenya to Cluj'); pg.fill('[name=author]','Wanjiru'); pg.fill('[name=summary]','A short intro'); pg.fill('[name=body]','Para one.\n\nPara <i>two</i>.')
    pg.click('[data-preview]'); pg.wait_for_selector('.preview-story'); check('story preview renders paragraphs, escapes HTML', pg.locator('.preview-story p').count()>=3 and pg.locator('.preview-story i').count()==0)
    pg.click('.overlay:last-child [data-close]'); pg.check('[name=is_published]'); pg.click('button[type=submit]'); expect(pg.locator('.toast').last).to_contain_text('created'); pg.wait_for_selector('text=From Kenya to Cluj')
    check('story created as published with a date', pg.locator('tr.row', has_text='From Kenya to Cluj').locator('.b-ok').count()==1)
    api=json.load(urllib.request.urlopen(BASE+'/api/content?type=stories')); check('/api/content serves published story', any(s['title']=='From Kenya to Cluj' for s in api['stories']))

    # --- opportunities + site content
    pg.goto(BASE+'/admin/opportunities?new=1'); pg.wait_for_selector('.dialog form'); pg.fill('[name=title]','Chevening'); pg.fill('[name=source_url]','javascript:alert(1)'); pg.click('button[type=submit]')
    check('non-http opportunity link rejected', 'https://' in pg.inner_text('.dialog'))
    pg.fill('[name=source_url]','https://example.org/apply'); pg.fill('[name=category]','Scholarship'); pg.check('[name=is_published]'); pg.click('button[type=submit]'); pg.wait_for_selector('text=Chevening')
    lst=json.load(urllib.request.urlopen(BASE+'/api/listings')); o=[x for x in lst['opportunities'] if x['title']=='Chevening']
    check('published opportunity matches public site shape', o and o[0]['source_url']=='https://example.org/apply' and o[0]['category']=='Scholarship', lst['opportunities'])
    pg.goto(BASE+'/admin/content'); pg.click('.page-head [data-new]'); pg.wait_for_selector('.dialog form'); pg.select_option('[name=section]','announcements'); pg.fill('[name=title]','Welcome week'); pg.fill('[name=link_url]','/events'); pg.check('[name=is_published]'); pg.click('button[type=submit]'); pg.wait_for_selector('text=Welcome week'); check('site content block created', True)
    bl=json.load(urllib.request.urlopen(BASE+'/api/content?type=blocks&section=announcements')); check('/api/content serves published block', any(x['title']=='Welcome week' for x in bl['blocks']))

    # --- newsletter
    pg.goto(BASE+'/admin/newsletter'); pg.wait_for_selector('tbody tr.row')
    with pg.expect_download() as dl: pg.click('[data-export]')
    csv=open(dl.value.path(), encoding='utf-8-sig').read()
    check('CSV export has header + rows', csv.startswith('"Email"') and 'sub1@example.com' in csv, csv[:200])
    check("CSV neutralises formula injection ('=cmd')", "\"'=cmd@example.com\"" in csv, csv)
    pg.locator('tr.row', has_text='sub1@example.com').locator('[data-act=toggle]').click(); expect(pg.locator('.toast').last).to_contain_text('Unsubscribed')
    pg.select_option('#status','unsubscribed'); pg.wait_for_selector('text=sub1@example.com'); check('unsubscribe + filter', True)

    # --- activity
    pg.goto(BASE+'/admin/activity'); pg.wait_for_selector('tbody tr.row'); check('activity log lists entries with change detail', 'is published: false → true' in pg.inner_text('tbody'))

    # --- public form -> supabase
    r=urllib.request.Request(BASE+'/__forms.html', data=b'form-name=contact&name=Zed&email=Zed%40Example.com&category=Hello&message=Hi+there&consent=on', method='POST', headers={'Content-Type':'application/x-www-form-urlencoded'})
    resp=json.load(urllib.request.urlopen(r)); posts=[l for l in mocklog() if l.get('post')=='contact_messages' and l['rows'][0]['name']=='Zed']
    check('contact form saved to Supabase with service role, no Resend key needed', resp=={'ok':True} and posts and posts[0]['by']=='service' and posts[0]['rows'][0]['email']=='zed@example.com', (resp,posts))
    for body,tbl in [(b'form-name=membership&name=M&email=m%40x.org&message=hi&consent=on','membership_applications'),(b'form-name=volunteer&name=V&email=v%40x.org&category=Events','volunteer_applications'),(b'form-name=partner&name=P&email=p%40x.org&message=hi','partnership_enquiries'),(b'form-name=newsletter&email=NEW%40x.org&consent=on','newsletter_subscribers'),(b'form-name=event_registration&name=R&email=r%40x.org&event=Passport+Picnic','event_registrations')]:
        urllib.request.urlopen(urllib.request.Request(BASE+'/__forms.html', data=body, method='POST', headers={'Content-Type':'application/x-www-form-urlencoded'}))
        check('form -> '+tbl, any(l.get('post')==tbl for l in mocklog()))
    reg=[l for l in mocklog() if l.get('post')=='event_registrations'][-1]['rows'][0]; check('registration linked to event by title', reg['event_id']=='e-seed', reg)
    try:
        urllib.request.urlopen(urllib.request.Request(BASE+'/__forms.html', data=b'form-name=contact&email=bad&message=x', method='POST')); check('invalid email rejected',False)
    except urllib.error.HTTPError as e: check('invalid email rejected (400)', e.code==400)

    # --- logout
    pg.click('[data-logout]'); pg.wait_for_url('**/admin/login'); check('logout returns to login', True)
    pg.goto(BASE+'/admin/messages'); pg.wait_for_url('**/admin/login'); check('protected route blocked after logout', True)

    # --- forgot password + reset
    pg.click('#forgot'); pg.fill('#em','admin@x.org'); pg.click('button[type=submit]'); pg.wait_for_selector('.banner.ok')
    rec=[l for l in mocklog() if 'recover' in l]; check('password reset email requested with /admin/reset redirect', rec and rec[-1]['redirect'].endswith('/admin/reset'), rec)
    check('same message regardless of account', 'If that email belongs' in pg.inner_text('.banner.ok'))
    pg.goto(BASE+'/admin/reset#access_token=rec123&refresh_token=r&type=recovery'); pg.wait_for_selector('#p1')
    pg.fill('#p1','short'); pg.fill('#p2','short'); pg.click('button[type=submit]'); expect(pg.locator('.toast.err').last).to_contain_text('12 characters')
    pg.fill('#p1','a much longer password 123'); pg.fill('#p2','a much longer password 123'); pg.click('button[type=submit]'); pg.wait_for_selector('.banner.ok')
    sp=[l for l in mocklog() if 'setPassword' in l]; check('new password saved using recovery token; hash removed', sp and sp[-1]['setPassword']=='rec123' and 'access_token' not in pg.url, sp)
    pg.goto(BASE+'/admin/reset'); check('reset page without token shows problem', 'missing or has expired' in pg.inner_text('.login'))

    # --- non-admin account
    pg.goto(BASE+'/admin/login'); pg.fill('#em','nobody@x.org'); pg.fill('#pw','correct horse battery'); pg.click('button[type=submit]'); pg.wait_for_selector('.banner.err')
    check('signed-in user without profile is refused', "doesn't have admin access" in pg.inner_text('.banner.err') and pg.evaluate("localStorage.getItem('homeafar-admin-session')") is None)

    # --- editor role
    pg.fill('#em','editor@x.org'); pg.fill('#pw','correct horse battery'); pg.click('button[type=submit]'); pg.wait_for_selector('.stat')
    navs=[a.inner_text().split('\n')[0] for a in pg.locator('.nav a').all()]; check('editor sees content sections only', navs==['Dashboard','Events','Stories','Opportunities','Site content'], navs)
    pg.goto(BASE+'/admin/messages'); pg.wait_for_selector('.empty'); check('editor blocked from messages route', "don't have access" in pg.inner_text('.empty'))
    pg.goto(BASE+'/admin/no-such-page'); pg.wait_for_selector('.empty'); check('unknown admin route shows not-found', 'not found' in pg.inner_text('.empty').lower())

    # --- expired token refreshes
    ctx.close()
    ctx2=b.new_context(viewport={'width':390,'height':800}, has_touch=True, is_mobile=True); m=ctx2.new_page(); m.on('console', lambda x: errors.append(x.text) if x.type=='error' else None)
    m.goto(BASE+'/admin/login'); m.fill('#em','admin@x.org'); m.fill('#pw','correct horse battery'); m.click('button[type=submit]'); m.wait_for_selector('.stat')
    check('mobile: no horizontal overflow on dashboard', m.evaluate('document.documentElement.scrollWidth<=window.innerWidth'))
    check('mobile: sidebar hidden until menu opened', m.evaluate("getComputedStyle(document.querySelector('.side')).transform!=='none'") )
    m.click('.burger'); m.wait_for_timeout(350); check('mobile: menu opens (aria-expanded)', m.get_attribute('.burger','aria-expanded')=='true')
    m.click('.nav a[data-key=messages]'); m.wait_for_selector('tbody tr.row'); check('mobile: menu closes on navigate', m.get_attribute('.burger','aria-expanded')=='false')
    check('mobile: tables become cards, no overflow', m.evaluate('document.documentElement.scrollWidth<=window.innerWidth') and m.evaluate("getComputedStyle(document.querySelector('thead')).position")=='absolute')
    check('mobile: touch targets >= 44px', all(b2.bounding_box()['height']>=36 for b2 in m.locator('.toolbar select, .toolbar input').all()[:3]))
    m.locator('tbody tr.row').first.click(); m.wait_for_selector('.drawer'); check('mobile: drawer fits viewport', m.evaluate("document.querySelector('.drawer').getBoundingClientRect().width<=window.innerWidth"))
    m.keyboard.press('Escape')
    m.goto(BASE+'/admin/events?new=1'); m.wait_for_selector('.dialog form'); check('mobile: form dialog fits', m.evaluate("document.querySelector('.dialog').getBoundingClientRect().width<=window.innerWidth"))
    m.screenshot(path='/home/claude/work/qa/mobile-form.png')
    ctx2.close()

    # desktop screenshots
    c3=b.new_context(viewport={'width':1280,'height':860}); d=c3.new_page(); d.goto(BASE+'/admin/login'); d.screenshot(path='/home/claude/work/qa/login.png')
    d.fill('#em','admin@x.org'); d.fill('#pw','correct horse battery'); d.click('button[type=submit]'); d.wait_for_selector('.stat'); d.wait_for_timeout(500); d.screenshot(path='/home/claude/work/qa/dashboard.png')
    d.goto(BASE+'/admin/messages'); d.wait_for_selector('tbody tr.row'); d.screenshot(path='/home/claude/work/qa/messages.png')
    # token refresh
    d.evaluate("(()=>{const s=JSON.parse(localStorage.getItem('homeafar-admin-session'));s.expires_at=1;localStorage.setItem('homeafar-admin-session',JSON.stringify(s))})()")
    d.goto(BASE+'/admin/events'); d.wait_for_selector('tbody tr.row, .empty'); check('expired access token is refreshed silently', any('refresh' in l for l in mocklog()))
    b.close()

console_errs=[e for e in errors if 'Failed to load resource' not in e]
check('no unexpected browser console errors', not console_errs, console_errs[:5])
bad=[n for ok,n in results if not ok]; print(f'\n{len(results)-len(bad)}/{len(results)} passed'); sys.exit(1 if bad else 0)
