"""Offline X startup with an isolated extension. All non-extension requests are intercepted."""
from time import monotonic
def wait_panel(panel, expression, arg=None, polling=80):
    end=monotonic()+7
    while not panel.evaluate(expression,arg):
        if monotonic()>end: raise AssertionError(expression)
        panel.wait_for_timeout(polling)

from pathlib import Path
from playwright.sync_api import sync_playwright, expect
import tempfile
from time import perf_counter

root = Path(__file__).resolve().parents[1]
import os
ext = Path(os.environ.get('BEYONDV_EXTENSION', root/'extension/.output/chrome-mv3'))
screens = root/'verify/screens'
def viewer(name):
    return f'<a data-testid="AppTabBar_Profile_Link" href="/{name}">Profile</a>'
def cell(name,blue):
    badge='<svg><use href="#icon-verified-premium-color"></use></svg>' if blue else ''
    if name=='nova':
        return f'<div role="button"><a href="/nova">Nova</a>{badge}<div><a href="/nova">@nova</a><span>Follows you</span></div><p>See <a href="/other">@other</a></p><button>Follow back</button></div>'
    return f'<div data-testid="UserCell" ><a href="/{name}">{name.title()}</a>{badge}<span data-testid="userFollowIndicator">Follows you</span><button data-testid="1-follow">Follow back</button></div>'
with tempfile.TemporaryDirectory() as profile, sync_playwright() as p:
    # Route browser-initiated background navigations too. The test profile alone
    # resolves x.com to this ephemeral server and blocks all other DNS.
    import ssl, threading, datetime
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import ec
    key=ec.generate_private_key(ec.SECP256R1())
    issuer=x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME,'localhost')])
    now=datetime.datetime.now(datetime.timezone.utc)
    cert=(x509.CertificateBuilder().subject_name(issuer).issuer_name(issuer)
          .public_key(key.public_key()).serial_number(1)
          .not_valid_before(now-datetime.timedelta(minutes=1))
          .not_valid_after(now+datetime.timedelta(minutes=10)).sign(key,hashes.SHA256()))
    import hashlib, base64
    spki=base64.b64encode(hashlib.sha256(key.public_key().public_bytes(
        serialization.Encoding.DER,serialization.PublicFormat.SubjectPublicKeyInfo)).digest()).decode()
    pem=Path(profile)/'localhost.pem'
    pem.write_bytes(cert.public_bytes(serialization.Encoding.PEM)+key.private_bytes(
        serialization.Encoding.PEM,serialization.PrivateFormat.PKCS8,serialization.NoEncryption()))
    calls=[]
    class Fixture(BaseHTTPRequestHandler):
        def do_GET(self):
            if self.path=='/home':
                body=viewer('alice')+'<main></main>'
            elif self.path in ['/alice','/bob','/slow']:
                name=self.path[1:]
                total='12,345' if name=='alice' else '0'
                if name=='slow':
                    import time
                    time.sleep(1)
                body=viewer(name)+f'<main><a href="/{name}/followers">{total} Followers</a><a href="/{name}/verified_followers">3 Verified Followers</a></main>'
            elif self.path in ['/mira','/jo','/rollback']:
                name=self.path[1:]
                label='Follow @mira (@jo)' if name=='jo' else 'Follow @'+name
                body=viewer('alice')+f'''<main><div data-testid="UserName"><span>@{name}</span><span data-testid="userFollowIndicator">Follows you</span></div>
                <button data-testid="42-follow" aria-label="{label}" onclick="setTimeout(()=>sessionStorage.setItem('clicked','1'),700);this.dataset.testid='42-unfollow'">Follow</button>
                <script>if(sessionStorage.clicked && location.pathname==='/mira') document.querySelector('button').dataset.testid='42-unfollow';</script></main>'''
            elif self.path.endswith('/followers'):
                name=self.path.split('/')[-2]
                calls.append(name)
                rows=cell('mira',True)+cell('jo',False) if name=='alice' else cell('sol',False)
                if name=='alice' and calls.count('alice')>1: rows=cell('luna',False)+cell('nova',True)+rows
                body=viewer('alice' if name=='wrong' else name)+'<main>'+rows+'</main>'
                if name=='slow':
                    body=viewer(name)+'<main></main><script>setTimeout(()=>document.querySelector("main").innerHTML='+repr(rows)+',1700)</script>'
            else:
                self.send_response(204)
                self.end_headers()
                return
            self.send_response(200)
            self.send_header('Content-Type','text/html; charset=utf-8')
            self.send_header('Cache-Control','no-store')
            self.end_headers()
            self.wfile.write(body.encode())
    server=ThreadingHTTPServer(('127.0.0.1',0),Fixture)
    tls=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    tls.load_cert_chain(pem)
    server.socket=tls.wrap_socket(server.socket,server_side=True)
    threading.Thread(target=server.serve_forever,daemon=True).start()
    c=p.chromium.launch_persistent_context(profile,channel='msedge',headless=True,locale='zh-CN',viewport={'width':365,'height':720},
      args=[f'--ignore-certificate-errors-spki-list={spki}',f'--disable-extensions-except={ext}',f'--load-extension={ext}','--disable-background-networking',
            f'--host-resolver-rules=MAP x.com 127.0.0.1:{server.server_port},MAP * ~NOTFOUND','--no-proxy-server','--disable-quic'])
    sw=c.service_workers[0] if c.service_workers else c.wait_for_event('serviceworker')
    b=c.pages[0]
    b.goto(sw.url.rsplit('/',1)[0]+'/popup.html')
    b.evaluate("chrome.storage.local.set({paused:false})")
    x=c.new_page()
    start=perf_counter()
    x.goto('https://x.com/home')
    try: expect(b.locator('[data-person=mira]')).to_be_visible()
    except Exception:
        print(calls,b.locator('body').inner_text(),[(t.url,t.evaluate('document.hidden')) for t in c.pages],b.evaluate("chrome.storage.local.get(null)"),flush=True)
        raise
    print('first load ms',round(1000*(perf_counter()-start)))
    expect(b.locator('#totalFans')).to_have_text('12,345',timeout=5000)
    assert b.locator('.person').count()==2
    assert calls==['alice'] and not b.locator('.unread').count()
    assert b.locator('[data-person=mira] .chip').inner_text()=='蓝 V'
    assert b.locator('[data-person=jo] .chip').inner_text()=='非蓝 V'
    assert b.evaluate('chrome.runtime.getManifest().action.default_popup')=='popup.html'
    def follow(name):
        b.locator('[data-backfollow='+name+']').evaluate('el=>el.click()')
    follow('mira')
    expect(b.locator('[data-person=mira] .relation')).to_have_text('互相关注',timeout=15000)
    assert not b.locator('[data-backfollow=mira]').count()
    follow('jo')
    expect(b.locator('[role=status]')).to_contain_text('未确认',timeout=20000)
    assert b.locator('[data-backfollow=jo]').count()==1
    b.reload()
    expect(b.locator('[role=status]')).to_contain_text('未确认')
    b.screenshot(path=root/'verify/screens/06-follow.png')
    b.evaluate('''async()=>{const key='people:alice';const list=(await chrome.storage.local.get(key))[key];
      await chrome.storage.local.set({[key]:[...list,{...list[1],handle:'rollback',name:'Rollback',mutual:false}]})}''')
    follow('rollback')
    expect(b.locator('[role=status]')).to_contain_text('@rollback',timeout=20000)
    assert b.locator('[data-backfollow=rollback]').count()==1
    b.evaluate('''async()=>{const key='people:alice';const list=(await chrome.storage.local.get(key))[key];
      await chrome.storage.local.set({[key]:list.filter(p=>p.handle!=='rollback')})}''')
    def switch(name):
        x.evaluate("n=>document.querySelector('a').href='/'+n",name)
        expect(b.locator('#status')).to_contain_text('@'+name)
    switch('bob')
    expect(b.locator('.person')).to_have_count(1)
    expect(b.locator('#totalFans')).to_have_text('0')
    assert '@sol' in b.locator('.person').inner_text()
    switch('alice')
    expect(b.locator('.person')).to_have_count(4)
    assert [e.get_attribute('data-person') for e in b.locator('.person').all()]==['luna','nova','mira','jo']
    expect(b.locator('.unread')).to_have_count(2)
    assert b.locator('[data-person=nova] .chip').inner_text()=='蓝 V'
    b.wait_for_timeout(650)
    b.screenshot(path=screens/'04-auto.png',full_page=True)
    assert len(c.pages)==2 and calls==['alice','bob','alice'], (calls,len(c.pages))
    switch('wrong')
    expect(b.locator('#status')).to_contain_text('不一致')
    assert not b.evaluate("chrome.storage.local.get('people:wrong')")
    b.screenshot(path=screens/'04-mismatch.png',full_page=True)
    # Inject a quota error only at the local persistence boundary, in this temporary profile.
    sw.evaluate('''()=>{
        const set=chrome.storage.local.set.bind(chrome.storage.local)
        chrome.storage.local.set=(d,...rest)=>d['people:full']?Promise.reject(new Error('QUOTA_BYTES')):set(d,...rest)
    }''')
    switch('full')
    expect(b.locator('#status')).to_contain_text('本地空间不足')
    assert not b.evaluate("chrome.storage.local.get('people:full')")
    switch('slow')
    expect(b.locator('#status')).to_contain_text('正在同步')
    b.wait_for_timeout(400)
    b.locator('#pause').evaluate('e=>e.click()')
    expect(b.locator('#status')).to_contain_text('已暂停')
    b.locator('#pause').evaluate('e=>e.click()')
    b.wait_for_timeout(3000)
    assert not b.evaluate("chrome.storage.local.get('people:slow')")
    expect(b.locator('#totalFans')).to_have_text('0',timeout=4000)
    b.locator('#pause').evaluate('e=>e.click()')
    expect(b.locator('#status')).to_contain_text('已暂停')
    switch('stopped')
    b.wait_for_timeout(3200)
    assert calls==['alice','bob','alice','wrong','full','slow'],calls
    b.locator('[data-tab=settings]').evaluate('e=>e.click()')
    assert b.locator('#auto').is_checked()
    b.locator('#auto').evaluate('e=>e.click()')
    wait_panel(b,"async()=> (await chrome.storage.local.get('autoFollowers')).autoFollowers===false")
    b.locator('#pause').evaluate('e=>e.click()')
    switch('disabled')
    b.wait_for_timeout(700)
    assert 'disabled' not in calls
    b.screenshot(path=screens/'04-disabled.png',full_page=True)
    c.close()
    server.shutdown()
    server.server_close()
    print('automatic snapshot passed')
