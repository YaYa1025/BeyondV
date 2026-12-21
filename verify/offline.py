"""Playwright + installed Edge. Route every page request to fixtures or abort."""
from time import monotonic
def wait_panel(panel, expression, arg=None, polling=80):
    end=monotonic()+7
    while not panel.evaluate(expression,arg):
        if monotonic()>end: raise AssertionError(expression)
        panel.wait_for_timeout(polling)

from pathlib import Path
from playwright.sync_api import sync_playwright
from datetime import datetime, timezone, timedelta
from time import perf_counter
import tempfile

root = Path(__file__).resolve().parents[1]
import os
extension = Path(os.environ.get('BEYONDV_EXTENSION', root / "extension/.output/chrome-mv3"))
out = Path(os.environ.get('BEYONDV_SCREENS',root/'verify/screens'))
out.mkdir(exist_ok=True)
stamp = (datetime.now(timezone.utc)-timedelta(minutes=15)).isoformat()
def post(name, ident, badge='Blue verified', views=12000):
    icon = f'<svg data-testid="icon-verified" aria-label="{badge}" width="12" height="12"></svg>' if badge else ''
    return f"""<article data-testid="tweet" style="height:120px">
    <div data-testid="User-Name"><a href="/{name}">{name}</a>{icon}</div>
    <a href="/{name}/status/{ident}"><time datetime="{stamp}">15m</time></a>
    <span class="views" aria-label="{views} views"></span>
    <span class="likes" aria-label="2 likes"></span>
    <span aria-label="3 replies"></span><span aria-label="1 repost"></span>
    </article>"""

def fixture(account):
    return f"""<!doctype html><meta charset="utf-8"><a data-testid="AppTabBar_Profile_Link" href="/{account}">Profile</a>
      <main data-testid="primaryColumn"><div role="tab" aria-selected="true">Following</div>
      {post("writer",1)+post("plain",2,"",5000) if account=="alice" else post("other",3,"Government")}
      </main>"""
with tempfile.TemporaryDirectory() as profile, sync_playwright() as p:
    def launch(auto=False,first=False):
        ctx=p.chromium.launch_persistent_context(profile,channel='msedge',headless=True,locale='zh-CN',viewport={'width':390,'height':750},
          args=[f'--disable-extensions-except={extension}',f'--load-extension={extension}','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND','--no-proxy-server'])
        ctx.route('**/*',lambda r: r.continue_() if r.request.url.startswith('chrome-extension://') else r.fulfill(content_type='text/html',body=fixture('alice')) if r.request.url=='https://x.com/home' else r.abort())
        ctx.set_default_timeout(6500)
        sw=ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker')
        panel=ctx.pages[0]
        panel.on('pageerror',lambda e: print(str(e)))
        page=ctx.new_page()
        page.goto('https://x.com/home')
        page.locator('[data-bv-post="1"]').wait_for()
        panel.goto(sw.url.rsplit('/',1)[0]+'/popup.html')
        if first:
            panel.wait_for_selector('#pause')
            assert not panel.evaluate("async()=> (await chrome.storage.local.get('paused')).paused"), 'fresh install paused'
        wait_panel(panel,"""async()=>{
          const posts=(await chrome.storage.local.get('posts:alice'))['posts:alice']
          return ['1','2'].every(id=>posts?.some(p=>p.postId===id))
        }""")
        return ctx,panel,page
    c,b,x=launch(first=True)
    assert c.service_workers[0].evaluate("async()=>{await chrome.action.openPopup();return true}")
    wait_panel(b,"()=>chrome.extension.getViews({type:'popup'}).some(w=>w.innerWidth>300 && w.document.title==='BeyondV' && w.document.querySelector('[data-tab=people]'))")
    import json
    session=c.browser.new_browser_cdp_session()
    page_id=c.new_cdp_session(b).send('Target.getTargetInfo')['targetInfo']['targetId']
    def layout(query):
        target=next(t for t in session.send("Target.getTargets")['targetInfos'] if t['url']==b.url+query and t['targetId']!=page_id)
        sid=session.send('Target.attachToTarget',{'targetId':target['targetId']})['sessionId']
        session.send('Target.sendMessageToTarget',{'sessionId':sid,'message':json.dumps({'id':1,'method':'Runtime.evaluate','params':{'expression':"document.querySelector('#layout').click()",'userGesture':True}})})
        b.wait_for_timeout(1200)
        wait_panel(b,"async type=>(await chrome.runtime.getContexts({})).some(v=>v.contextType===type)",'POPUP' if query else 'SIDE_PANEL')
    layout('')
    assert not b.evaluate("chrome.action.getPopup({})")
    layout('?panel')
    assert b.evaluate("chrome.action.getPopup({})").endswith('popup.html')
    b.evaluate("()=>chrome.extension.getViews({type:'popup'}).forEach(w=>w.close())")
    def check(t):
        try: wait_panel(b,'s=>document.body.innerText.includes(s)',arg=t,polling=100)
        except Exception:
            print('expected',t,b.locator('body').inner_text()[:850])
            raise
    def click(selector):
        b.locator(selector).evaluate('el=>el.click()')
    def snap(name):
        b.wait_for_timeout(550)
        b.screenshot(path=out/(name+'.png'),full_page=True,animations='disabled')
        assert b.locator('#panel').inner_text().strip()
    check('@alice')
    for selector, title, visible in [('#layout','切到右侧栏','右侧栏'),('#pause','暂停采集','暂停')]:
        button=b.locator(selector)
        assert visible in button.inner_text() and button.get_attribute('aria-label')==button.get_attribute('title')==title
    snap('icons-active')
    b.locator('#pause').hover()
    snap('icons-hover')
    assert b.evaluate("chrome.runtime.getManifest().side_panel.default_path")== 'popup.html?panel'
    x.locator('[data-bv-post="1"]').wait_for()
    assert x.locator('[data-bv-menu]').count()==1
    x.locator('[data-bv-post="1"]').hover()
    x.locator('[data-bv-post="1"]').click()
    x.screenshot(path=out/'04-feed.png')
    wait_panel(b,"async()=> (await chrome.storage.local.get('posts:alice'))['posts:alice'].some(o=>o.reach.following===3)")
    click('[data-tab=settings]')
    def option(key,value):
        b.locator('[data-option='+key+']').select_option(value)
    click('#alerts>summary')
    b.locator('#alerts').scroll_into_view_if_needed()
    snap('07-display')
    click('#skins>summary')
    for skin in ['signal','badges','sticker','terminal','neon','heat']:
        click('[data-skin='+skin+']')
        wait_panel(b,"async k=>(await chrome.storage.local.get('settings')).settings.skin===k",skin)
    b.locator('[data-skin=sticker]').scroll_into_view_if_needed()
    snap('07-themes')
    click('#skins>summary')
    option('unit','minute')
    x.evaluate('''()=>document.querySelector('article').insertAdjacentHTML('beforeend','<div role="group"><button>Like</button></div>')''')
    option('viewPosition','actions')
    x.locator('[data-bv-views="1"]').wait_for()
    x.locator('[data-bv-post="1"]').click()
    x.mouse.move(3,4)
    x.screenshot(path=out/'07-post.png')
    option('viewPosition','labels')
    x.locator('[data-bv-views="1"]').wait_for(state='detached')
    click('#alerts>summary')
    click('#filterOptions>summary')
    option('action','hide')
    option('badgeFilter','none')
    b.locator('#filters [name=views]').fill('4000')
    b.locator('#filters [name=title]').fill('plain')
    click('#filters .apply')
    x.locator('article').first.wait_for(state='hidden')
    assert x.locator('article').nth(1).is_visible()
    b.locator('#filters').scroll_into_view_if_needed()
    snap('04-filter')
    option('quick','all')
    x.locator('article').first.wait_for()
    click('[data-load=filters]')
    x.locator('article').first.wait_for(state='hidden')
    option('quick','all')
    option('action','mark')
    click('#scoreOptions>summary')
    for name in ['speed','ratio']:
        b.locator('#rules [name=title]').fill(name)
        b.locator('#rules [name=speed]').fill('75' if name=='speed' else '15')
        click('#rules .apply')
    click('[data-load=rules][data-index="0"]')
    assert b.locator('#rules [name=speed]').input_value()=='75'
    click('[data-reset]')
    option('theme','light')
    option('language','en')
    check('Advanced filters')
    b.locator('[data-option=language]').scroll_into_view_if_needed()
    snap('04-theme')
    option('language','zh')
    option('density','full')
    x.locator('[data-bv-post="1"][data-density=full]').wait_for()
    click('[data-toggle=enhance]')
    x.locator('[data-bv-menu]').wait_for(state='detached')
    assert not x.locator('[data-bv-post]').count()
    click('[data-toggle=enhance]')
    x.locator('[data-bv-menu]').wait_for()
    click('[data-tab=rank]')
    click('#sampleOptions>summary')
    option('depth','deep')
    click('[data-kind=views]')
    check('@writer')
    click('#sampleOptions>summary')
    snap('04-deep')
    b.evaluate("chrome.storage.local.remove('settings')")
    click('[data-tab=people]')
    x.evaluate('s=>document.querySelector("main").insertAdjacentHTML("afterbegin",s)',post('writer',1))
    x.evaluate('document.querySelector("article").style.display="none"')
    x.locator('article').nth(1).locator('[data-bv-post]').wait_for()
    x.evaluate('document.querySelector("article").remove()')
    x.evaluate('''()=>document.body.insertAdjacentHTML("beforeend",'<div data-testid="HoverCard"><a href="/plain/verified_followers">100 Verified Followers</a></div>')''')
    x.wait_for_timeout(300)
    assert all(o['followers'] is None for o in b.evaluate("chrome.storage.local.get('posts:alice')")['posts:alice'])
    x.evaluate('document.querySelector("[data-testid=HoverCard]").remove()')
    print('04 controls passed')
    conflict=c.new_page()
    conflict.route('https://x.com/notifications',lambda r:r.fulfill(content_type='text/html',
        body='<a data-testid="AppTabBar_Profile_Link" href="/first">Profile</a><button data-testid="SideNav_AccountSwitcher_Button"><span>@second</span></button><main><article data-testid="notification"><a href="/stale">Old</a> followed you</article></main>'))
    conflict.goto('https://x.com/notifications')
    check('检测到不同账号')
    conflict.evaluate("document.querySelector('button').remove()")
    check('@first')
    b.wait_for_timeout(400)
    assert not b.evaluate("chrome.storage.local.get('people:first')"), 'initial conflict leaked'
    conflict.close()
    check('@alice')
    click('[data-tab=rank]')
    check('0/2')
    def route(path,content):
        x.evaluate("""([path,s])=>{ history.pushState(null,'',path);document.querySelector('main').innerHTML=s }""",[path,content])
    def follower(user,blue=False):
        badge='<svg data-testid="icon-verified" aria-label="Blue verified"></svg>' if blue else ''
        return f'<div data-testid="UserCell" style="height:80px"><a href="/{user}">{user.title()}</a>{badge}<span data-testid="userFollowIndicator">Follows you</span><button data-testid="1-unfollow">Following</button></div>'
    premium='<svg aria-hidden="true"><use href="#icon-verified-premium-color"></use></svg>'
    mixed=follower('sam').replace('</a>', '</a>'+premium).replace('</div>','<div data-testid="UserDescription"><a href="/another">@another</a></div></div>')
    route('/messages',post('private',917))
    x.wait_for_timeout(500)
    assert not x.locator('[data-bv-post]').count()
    assert b.evaluate("async()=>!(await chrome.storage.local.get('posts:alice'))['posts:alice'].some(p=>p.postId==='917')")
    route('/alice/followers',mixed)
    check('@sam')
    assert '蓝 V' in b.locator('[data-person="sam"] .chip').inner_text() and '非蓝' not in b.locator('[data-person="sam"]').inner_text()
    x.evaluate("document.querySelector('a').href='/second'")
    route('/home',follower('fresh').replace('</a>', '</a>'+premium))
    check('@second')
    click('[data-tab=people]')
    check('@fresh')
    assert '@sam' not in b.locator('body').inner_text()
    b.locator('#find').fill('@second')
    check('这是当前登录账号')
    t0=perf_counter()
    x.evaluate("document.querySelector('a').href='/alice'")
    check('@sam')
    print('switch ms',round((perf_counter()-t0)*1000))
    assert '@fresh' not in b.locator('body').inner_text()
    route('/home',post('writer',1))
    b.evaluate("chrome.storage.local.remove('people:alice')")
    portrait='https://pbs.twimg.com/profile_images/123/jennie_normal.jpg'
    c.route(portrait,lambda r:r.fulfill(path=root/'verify/portrait-44.jpg',headers={'Access-Control-Allow-Origin':'*','Content-Type':'image/jpeg'}))
    jennie=follower('jennie').replace('Jennie',f'<img width="36" crossorigin="anonymous" src="{portrait}">Jennie')
    atango=follower('atango',True).replace('1-unfollow','1-follow').replace('Following','Follow back')
    broken='https://pbs.twimg.com/profile_images/456/missing.jpg'
    atango=atango.replace('Atango',f'<img src="{broken}">Atango')
    route('/alice/followers',jennie+atango)
    check('谁关注了我')
    check('@jennie')
    assert b.locator('.person').count()==2
    assert b.locator('[data-person=jennie] .relation').inner_text(timeout=1500)=='互相关注'
    assert b.locator('[data-person=atango] .relation').inner_text()=='未回关'
    wait_panel(b,"()=>document.querySelector('[data-person=jennie] .face img')?.naturalWidth>0")
    assert b.locator('[data-person=jennie] .relation').is_visible()
    wait_panel(b,"()=>!document.querySelector('[data-person=atango] .face img')")
    assert b.locator('[data-person=atango] .face').inner_text()=='A'
    assert any(p.get('avatar')==broken for p in b.evaluate("chrome.storage.local.get('people:alice')")['people:alice'])
    b.set_viewport_size({'width':320,'height':720})
    assert b.locator('.person').evaluate_all('rows=>rows.every(r=>r.scrollWidth<=r.clientWidth)')
    snap('05-narrow')
    b.set_viewport_size({'width':390,'height':750})
    snap('03-live-followers')
    b.locator('#find').fill('jen')
    assert b.locator('.person').count()==1
    b.locator('#find').fill('void')
    snap('03-live-empty')
    click('[data-filter="reset"]')
    assert b.locator('.person').count()==2
    route('/alice/verified_followers',follower('atango',True))
    check('认证粉丝')
    assert b.locator('.person').count()==2
    click('[data-filter="none"]')
    assert b.locator('.person').count()==1
    click('.person')
    check('查看 X 主页')
    click('[data-back]')
    click('[data-filter="all"]')
    route('/bob/followers',follower('stranger'))
    check('其他人的粉丝')
    x.evaluate("history.pushState(null,'','/alice/followers');document.body.append(document.createElement('span'))")
    check('我的粉丝')
    x.evaluate('s=>document.querySelector("main").insertAdjacentHTML("beforeend",s)', '<div data-testid="UserCell"><a href="/suggested"><span>Follows you</span></a><div data-testid="UserDescription"><span>关注了你</span></div></div>'+follower('actual'))
    check('@actual')
    assert '@stranger' not in b.locator('body').inner_text()
    assert '@suggested' not in b.locator('body').inner_text()
    route('/notifications',f'<article data-testid="notification"><a href="/nova">Nova</a> followed you<time datetime="{stamp}">15m</time></article>')
    check('@nova')
    assert '@stranger' not in b.locator('body').inner_text()
    assert '关注时间' in b.locator('[data-person=nova]').inner_text()
    assert b.locator('[data-person=nova] .relation').inner_text()=='关系未知'
    latest=datetime.now(timezone.utc).isoformat()
    route('/notifications',f'<article data-testid="notification"><a href="/atango">Atango</a> followed you<time datetime="{latest}">now</time></article>')
    b.locator('#people .person[data-person="atango"]').wait_for()
    assert b.locator('.person').count()==4
    check('通知 · 本屏识别')
    snap('03-live-notifications')
    click('[data-read]')
    wait_panel(b,"()=>!document.querySelector('.unread')")
    assert b.evaluate('document.documentElement.scrollWidth<=innerWidth')
    route('/writer',post('writer',1))
    check('账号概览')
    route('/home',post('writer',1)+post('plain',2,'',5000))
    click('[data-tab=rank]')
    check('0/2')
    click('[data-kind=views]')
    redesign=c.new_page()
    redesign.route('https://x.com/home',lambda r:r.fulfill(content_type='text/html',
        body='<meta charset="utf-8"><a data-testid="AppTabBar_Profile_Link" href="/modern">Profile</a><main></main>'))
    redesign.goto('https://x.com/home')
    check('@modern')
    click('[data-tab=rank]')
    def display(html):
        redesign.evaluate('html=>document.querySelector("main").innerHTML=html',html)
    def expect_views(post_id, views):
        deadline=perf_counter()+3
        while perf_counter()<deadline:
            saved=b.evaluate("async()=>(await chrome.storage.local.get('posts:modern'))['posts:modern'] || []")
            if any(o['postId']==post_id and o['views']==views for o in saved):
                return
            b.wait_for_timeout(40)
        raise AssertionError((post_id,views,saved,b.locator('#status').inner_text()))
    def wait_seen(post_id):
        deadline=perf_counter()+4
        while perf_counter()<deadline:
            saved=b.evaluate("async()=>(await chrome.storage.local.get('posts:modern'))['posts:modern'] || []")
            if any(o['postId']==post_id and o.get('seenAt') for o in saved):
                return
            b.wait_for_timeout(40)
        raise AssertionError(('not seen',post_id,saved,b.locator('#status').inner_text()))
    for month,ident in [(11,'1800000000000000001'),(12,'2130300000000000001')]:
        html=(root/f'verify/fixtures/x-2026-{month}.html').read_text(encoding='utf-8-sig')
        # The fixtures use fixed 2024/2026 Snowflake IDs, while the product
        # deliberately prefers the Snowflake timestamp. Rewrite the ID as a
        # fresh current-time Snowflake for this date-sensitive "today" test.
        current=datetime.now(timezone.utc)
        fresh=((int(current.timestamp()*1000)-1288834974657)<<22)+1
        html=html.replace(ident,str(fresh))
        ident=str(fresh)
        start=perf_counter()
        display(html)
        expect_views(ident,440)
        save_ms=round((perf_counter()-start)*1000)
        b.locator('a[href$="/status/'+ident+'"]').first.wait_for(state='attached')
        print('sample',month,'saved',save_ms,'ms; panel DOM',round((perf_counter()-start)*1000),'ms')
    records=b.evaluate("async()=>(await chrome.storage.local.get('posts:modern'))['posts:modern']")
    assert records[-1]['verifiedType']=='blue'
    assert len(records)==2 and all(o['username']=='sample_user' and o['likes']==3 and o['replies']==0 for o in records)
    assert all(int(datetime.fromisoformat(o['createdAt']).timestamp()*1000)==(int(o['postId'])>>22)+1288834974657 for o in records)
    check('@sample_user')
    snap('redesign')
    display(html.replace('440 次观看','无').replace('440 views. View post analytics','View count').replace('>440<','>1.2K<'))
    expect_views(ident,1200)
    redesign.evaluate("""s=>{
        document.querySelector('main').innerHTML=s
        document.querySelector('article').__reactFiber$demo={memoizedProps:{
        tweet:{rest_id:'51',user:{core:{screen_name:'fiber'},relationship_counts:{followers:81}},views:{count:'412'}}}}
        }""",post('fiber',51).replace('12000 views','View count'))
    expect_views('51',412)
    check('1/2')
    redesign.evaluate("""()=>{const a=document.querySelector('article');
        a.__reactFiber$demo.memoizedProps.tweet.in_reply_to_status_id_str='42';
        a.__reactFiber$demo.memoizedProps.liveCounts={viewCount:510};
        a.querySelector('.likes').setAttribute('aria-label','99 likes')}""")
    expect_views('51',510)
    assert b.evaluate("async()=>Object.values(await chrome.storage.local.get(null)).some(v=>Array.isArray(v)&&v.some(p=>p.postId==='51'&&p.views===510&&p.parentId==='42'))")
    redesign.evaluate("""()=>document.querySelector('article a[href*="status"]').href='/fiber/status/52'""")
    redesign.wait_for_timeout(450)
    assert not any(o['postId']=='52' for o in b.evaluate("async()=>(await chrome.storage.local.get('posts:modern'))['posts:modern']"))
    display(''.join(post('series',i,views=i) for i in range(100,200)))
    expect_views('104',104)
    assert not any(o['postId']=='199' and o.get('seenAt') for o in b.evaluate("async()=>(await chrome.storage.local.get('posts:modern'))['posts:modern']"))
    for i in range(105,200,5):
        redesign.evaluate('i=>document.querySelectorAll("article")[i-100].scrollIntoView()',i)
        wait_seen(str(i+4))
    series=[o for o in b.evaluate("async()=>(await chrome.storage.local.get('posts:modern'))['posts:modern']") if o['username']=='series' and o.get('seenAt')]
    ids={int(o['postId']) for o in series}
    assert len(series)==len(ids)==100,(len(series),set(range(100,200))-ids)
    print('visible scroll records',len(series))
    # Preloaded cards must not be attributed to the next account.
    redesign.evaluate('s=>document.querySelector("main").insertAdjacentHTML("afterbegin",s)',post('preload',301))
    redesign.evaluate("""()=>document.querySelector('main').insertAdjacentHTML('afterbegin','<article data-testid="tweet" style="height:120px"></article>')""")
    redesign.evaluate("""s=>{const box=document.createElement('div'); box.innerHTML=s;
        document.querySelector('article').innerHTML=box.firstChild.innerHTML}""",post('delayed',303))
    redesign.wait_for_timeout(250)
    redesign.eval_on_selector('a','a=>a.href="/newviewer"')
    check('@newviewer')
    redesign.evaluate('scrollTo(0,0)')
    redesign.wait_for_timeout(600)
    leaked=b.evaluate("async()=>(await chrome.storage.local.get('posts:newviewer'))['posts:newviewer']||[]")
    display('<div role="article"><div role="link">'+post('quoted',302)+'</div></div>')
    redesign.wait_for_timeout(600)
    after=b.evaluate("async()=>(await chrome.storage.local.get('posts:newviewer'))['posts:newviewer']||[]")
    assert not leaked and not after, ([o['postId'] for o in leaked],[o['postId'] for o in after])
    redesign.close()
    check('@alice')
    click('[data-tab=rank]')
    check('0/2')
    click('[data-kind=growth]')
    # Reproduce the signed-in but empty feed with independent markup variants.
    # Both tabs should include loaded samples when there are no visible readings.
    variant=c.new_page()
    delayed=post('blueone',80).replace('<span class="views" aria-label="12000 views"></span>','<div data-engagement-action="views"><button aria-label="查看次数：1.2万">1.2万</button></div>')
    nested=post('plainone',81,'').replace('12000 views','View analytics')
    sample='<meta charset="utf-8"><a data-testid="AppTabBar_Profile_Link" href="/mix">Profile</a><main style="padding-top:1000px">'+delayed+nested+'<button data-testid="like"></button></main><aside><div data-testid="trend"><div dir="ltr">Trending in China</div><div dir="ltr">#CardTopic</div></div><a href="/search?q=%23LocalTopic&amp;src=trend_click">Topic</a></aside>'
    variant.route('https://x.com/home',lambda r:r.fulfill(content_type='text/html',body=sample))
    variant.goto('https://x.com/home')
    variant.evaluate("""()=>{const like=document.querySelector('[data-testid=like]');document.querySelectorAll('article')[1].append(like);like.__reactFiber$sample={memoizedProps:{tweet:{
      rest_id:'81',core:{user_results:{result:{core:{screen_name:'plainone'}}}},views:{count:'8000'}}}}
      document.querySelector('main').append(document.createElement('span'))}""")
    check('@mix')
    click('[data-tab=rank]')
    click('[data-kind=views]')
    check('@blueone')
    check('@plainone')
    assert '#CardTopic' not in b.locator('body').inner_text()
    variant.evaluate('''()=>{
      const items=[80,82].map(i=>({entryId:'tweet-'+i,content:{id:String(i)}}));
      const users={9:{screen_name:'unseen',followers_count:500,is_blue_verified:true}};
      const tweets={82:{id_str:'82',user:'9',created_at:new Date(Math.max(new Date().setHours(0,0,0,0),Date.now()-3600000)).toISOString(),full_text:'没有滚动也能读到的热帖 <b>原文</b>',views:{count:40000},favorite_count:120,reply_count:10,retweet_count:30}};
      const store={getState:()=>({entities:{tweets:{entities:tweets},users:{entities:users}}})};
      const storeFiber={memoizedProps:{value:{store}}}
      const itemsFiber={memoizedProps:{items},return:storeFiber}
      let current=itemsFiber
      for(let i=0;i<49;i++) current={memoizedProps:{},return:current}
      document.querySelector('article').__reactFiber$x=current
      document.querySelector('main').style.paddingTop='0'
    }''')
    check('没有滚动也能读到的热帖')
    assert not b.locator('.excerpt b').count()
    click('[data-kind=hot]')
    check('@unseen')
    assert b.locator('.rankrow').first.locator('.excerpt').get_attribute('href').endswith('/unseen/status/82')
    snap('today-hot')
    for k in ['growth','multiplier','potential','views']:
        click('[data-kind='+k+']')
        check('@unseen')
    assert variant.evaluate('scrollY')==0
    b.wait_for_timeout(750)
    snap('mixed-rank')
    click('[data-tab=compare]')
    check('86.7%')
    snap('mixed-compare')
    # Current X puts view counts and the author's handle in separate component snapshots.
    variant.evaluate("""()=>{
      for(const [i,name] of ['relayblue','relayplain','mismatch'].entries()){
        const a=document.createElement('article'), id=String((BigInt(Date.now()-1288834974657-60000)<<22n)+BigInt(i));
        a.innerHTML='<div class="x-middot-group"><a href="/'+name+'">'+name+'</a>'+
          (i?'':'<svg><use href="#icon-verified-premium-color"></use></svg>')+
          '<a href="/'+name+'/status/'+id+'">1m</a></div><div role="group" aria-label="Video"></div>'+
          '<div role="group" aria-label="4 likes"><button data-engagement-action="like">4</button></div>';
        const core=user=>({user_results:{result:{user}}});
        const state=data=>({memoizedState:{next:{memoizedState:{snapshot:{data}}}}});
        const view=state({views:{count:i?'5000':'25000'},__id:btoa('Tweet:'+id),core:core({rest_id:'900'})});
        const author=state({rest_id:id,core:core({rest_id:i===2?'901':'900',core:{screen_name:name}})});
        a.querySelector('button').__reactFiber$sample=i===1?{...author,return:view}:{...view,return:author};
        document.querySelector('main').append(a);
      }
    }""")
    click('[data-tab=rank]')
    check('@relayblue')
    check('@relayplain')
    assert '@mismatch' not in b.locator('body').inner_text()
    click('[data-tab=compare]')
    check('85.6%')
    snap('relay-compare')
    variant.close()
    # The first HomeTimeline response can arrive before X exposes the signed-in
    # account in navigation. Keep the response buffered and replay it once the
    # account appears, without requiring a scroll or another network request.
    late=c.new_page()
    late_timeline={
        'data':{'home':{'home_timeline_urt':{'instructions':[{
            'type':'TimelineAddEntries',
            'entries':[{
                'entryId':'tweet-701',
                'content':{'itemContent':{'tweet_results':{'result':{
                    'rest_id':'701',
                    'core':{'user_results':{'result':{
                        'rest_id':'7010',
                        'core':{'screen_name':'lateauthor','name':'Late Author'},
                        'legacy':{'screen_name':'lateauthor','name':'Late Author'},
                        'relationship_counts':{'followers':500},
                        'is_blue_verified':True,
                    }}},
                    'legacy':{
                        'created_at':datetime.now(timezone.utc).isoformat(),
                        'full_text':'late timeline post',
                        'favorite_count':4,
                        'reply_count':2,
                        'retweet_count':1,
                    },
                    'views':{'count':'9000'},
                }}}},
            }],
        }]}}},
    }
    late_state={'entities':{'users':{'entities':{'99':{'screen_name':'late','id_str':'99'}}}},
                'settings':{'remote':{'settings':{'screen_name':'late'}}}}
    late.route('https://x.com/home',lambda r:r.fulfill(
        content_type='text/html',
        body='<!doctype html><meta charset="utf-8"><script>window.__INITIAL_STATE__='+json.dumps(late_state)+'</script><main></main>'))
    late.route('**/i/api/graphql/*/HomeTimeline*',lambda r:r.fulfill(content_type='application/json',body=json.dumps(late_timeline)))
    late.route('**/i/api/graphql/*/UserByScreenName*',lambda r:r.fulfill(
        content_type='application/json',
        body=json.dumps({'data':{'user':{'result':{
            'rest_id':'99',
            'core':{'screen_name':'late'},
            'relationship_counts':{'followers':4321,'following':123},
        }}}})))
    late.goto('https://x.com/home')
    late.evaluate("""async()=>{
      document.cookie='ct0=fixture; path=/';
      await fetch('/i/api/graphql/test/HomeTimeline',{headers:{Authorization:'Bearer fixture','X-Csrf-Token':'fixture'}});
      await fetch('/i/api/graphql/test/UserByScreenName',{headers:{Authorization:'Bearer fixture','X-Csrf-Token':'fixture'}});
    }""")
    late.wait_for_timeout(300)
    late.evaluate("""()=>document.body.insertAdjacentHTML('afterbegin','<a data-testid="AppTabBar_Profile_Link" href="/late">Profile</a>')""")
    wait_panel(b,"async()=>((await chrome.storage.local.get('posts:late'))['posts:late']||[]).some(o=>o.postId==='701'&&o.views===9000)")
    wait_panel(b,"async()=>((await chrome.storage.local.get('total:late'))['total:late']||{}).count===4321")
    click('[data-tab=rank]')
    click('[data-kind=views]')
    check('@lateauthor')
    late.close()
    check('@alice')
    probe=c.new_page()
    variants=[
        post('absolute',11).replace('href="/absolute"','href="https://x.com/absolute?s=20"'),
        post('grouped',12).replace('12000 views','3 replies, 1 repost, 2 likes, 12,345 views'),
        '<div role="link">'+post('wrapped',13)+'</div>',
        post('compact',14).replace('<span class="views" aria-label="12000 views"></span>',
            '<a href="/compact/status/14/analytics">2.1万</a>'),
        '<article role="article">'+post('renamed',15).replace('User-Name','author-header')+'</article>',
    ]
    def markup(body):
        return '<meta charset="utf-8"><a data-testid="AppTabBar_Profile_Link" href="/probe">Profile</a><main>'+body+'</main>'
    probe.route('https://x.com/home',lambda r:r.fulfill(content_type='text/html',body=markup(''.join(variants))))
    probe.goto('https://x.com/home')
    check('@probe')
    click('[data-tab=rank]')
    b.wait_for_timeout(1800)
    def probe_rows():
        return b.evaluate("async()=>(await chrome.storage.local.get('posts:probe'))['posts:probe']||[]")
    found={r['username']:r['views'] for r in probe_rows()}
    assert found==dict(absolute=12000,grouped=12345,wrapped=12000,compact=21000,renamed=12000), (found,b.locator('body').inner_text(),probe.locator('a[href*="analytics"]').inner_text())
    click('[data-kind=views]')
    check('@grouped')
    snap('feed-variants')
    quoted='<div role="link">'+post('quoted',17).replace('12000 views','99999 views')+'</div>'
    outer=post('original',16).replace('<span class="views"',quoted+'<span class="views"')
    probe.evaluate('s=>document.querySelector("main").innerHTML=s',outer)
    check('@original')
    assert {r['username']:r['views'] for r in probe_rows() if r['postId'] in ('16','17')}=={'original':12000}
    mixed=outer.replace('data-testid="tweet"','role="article"',1).replace('/status/16','/status/19')
    probe.evaluate('s=>document.querySelector("main").innerHTML=s',mixed)
    b.wait_for_timeout(1600)
    assert {r['postId'] for r in probe_rows() if r['postId'] in ('17','19')}=={'19'}
    probe.evaluate('s=>document.querySelector("main").innerHTML=s',outer+post('hidden',18).replace('12000 views','View analytics'))
    check('未读到浏览量')
    check('本屏已读 1 条')
    snap('feed-partial')
    assert not any(r['postId']=='18' for r in probe_rows())
    click('[data-kind=growth]')
    probe.close()
    check('@alice')
    click('[data-tab=rank]')
    check('0/2')
    # Use only the viewer's own navigation. Author names in the timeline must never count.
    def viewer(html, expected):
        x.evaluate("html=>document.querySelector('#viewer').innerHTML=html",html)
        b.wait_for_timeout(1400)
        status=b.locator('#status').inner_text()
        assert expected in status, (html,expected,status)
    x.evaluate("document.querySelector('a').outerHTML='<header id=viewer><nav></nav></header>'")
    viewer('<a data-testid="AppTabBar_Profile_Link" href="https://x.com/Alice">Profile</a>','@alice')
    viewer('<a data-testid="AppTabBar_Profile_Link" href="https://x.com/Alice/?s=20">Profile</a>','@alice')
    viewer('<button data-testid="SideNav_AccountSwitcher_Button" aria-label="Accounts @Alice"></button>','@alice')
    viewer('<nav><a aria-label="个人资料" href="/alice"></a></nav>','@alice')
    viewer('<button data-testid="SideNav_AccountSwitcher_Button"><span>关注 @bob</span><span>@alice</span></button>','@alice')
    viewer('<button data-testid="SideNav_AccountSwitcher_Button"><span>关注 @bob</span></button>','停止采集')
    viewer('<article><header><nav><a aria-label="个人资料" href="/writer"></a></nav></header></article>','停止采集')
    before=b.evaluate("chrome.storage.local.get(null)")
    viewer('<a data-testid="AppTabBar_Profile_Link" href="/alice"></a><button data-testid="SideNav_AccountSwitcher_Button"><span>@bob</span></button>','检测到不同账号')
    x.evaluate('s=>document.querySelector("main").insertAdjacentHTML("afterbegin",s)',post('conflict',99))
    b.wait_for_timeout(1500)
    assert b.evaluate("chrome.storage.local.get(null)")==before
    x.eval_on_selector('main article','el=>el.remove()')
    route('/notifications','<article data-testid="notification"><a href="/stale">Old</a> followed you</article>')
    viewer('<a data-testid="AppTabBar_Profile_Link" href="/unrelated">Profile</a>','@unrelated')
    assert not b.evaluate("chrome.storage.local.get('people:unrelated')")
    viewer('<a data-testid="AppTabBar_Profile_Link" href="/alice">Profile</a>','@alice')
    route('/home',post('writer',1)+post('plain',2,'',5000))
    viewer('<a data-testid="AppTabBar_Profile_Link" href="/alice">Profile</a><button data-testid="SideNav_AccountSwitcher_Button"><span>@bob</span></button>','检测到不同账号')
    snap('identity-conflict')
    viewer('<a data-testid="AppTabBar_Profile_Link" href="https://invalid.example/writer"></a>','停止采集')
    snap('identity-missing')
    viewer('<a data-testid="AppTabBar_Profile_Link" href="/alice">Profile</a>','@alice')
    click('[data-tab=rank]')
    click('[data-kind=potential]')
    check('@writer')
    x.eval_on_selector('article','''(e,src)=>e.insertAdjacentHTML('afterbegin',
      '<div data-testid="quoteTweet"><a href="/writer"><img src="https://pbs.twimg.com/profile_images/999/quote.jpg"></a></div>'+
      '<a href="/writer"><img src="'+src+'"></a>')''',portrait)
    wait_panel(b,"src=>Array.from(document.querySelectorAll('.who img')).some(img=>img.src===src && img.naturalWidth>0)",arg=portrait)
    snap('potential')
    click('[data-kind=multiplier]')
    check('暂无有效粉丝数')
    snap('empty')
    x.evaluate("""()=>document.body.insertAdjacentHTML('beforeend','<div data-testid="HoverCard"><a href="/writer/followers">500 Followers</a><a href="/writer/verified_followers">10 Verified Followers</a></div>')""")
    check('1/2')
    check('24.0')
    x.eval_on_selector('.likes','e=>e.setAttribute("aria-label","116 likes")')
    check('116 喜欢')
    click('[data-post="1"]')
    check('1.00%')
    click('[data-post="1"]')
    snap('fans')
    click('[data-tab=settings]')
    snap('06-settings')
    click('#scoreOptions>summary')
    b.eval_on_selector('[data-key=lowFanMax]',"e=>{e.focus();e.value='123'}")
    x.eval_on_selector('.views','e=>e.setAttribute("aria-label","12300 views")')
    b.wait_for_timeout(1600)
    assert b.locator('[data-key=lowFanMax]').input_value()=='123'
    assert not b.locator('#auto').count()
    snap('settings')
    invalid = b.eval_on_selector('[data-key=lowFanMax]',"e=>{e.value='-1';e.dispatchEvent(new Event('change',{bubbles:true}));return e.validity.valid}")
    assert not invalid and not b.evaluate("chrome.storage.local.get('settings')")
    click('[data-tab=rank]')
    click('[data-kind=growth]')
    check('12,300')
    snap('growth')
    click('[data-tab=compare]')
    check('5,000')
    snap('compare')
    click('[data-share=posts]')
    check('50.0%')
    click('[data-share=views]')
    check('71.1%')
    click('#pause')
    check('已暂停')
    assert b.locator('#pause').get_attribute('aria-label')=='恢复采集'
    snap('icons-paused')
    x.eval_on_selector('.views','e=>e.setAttribute("aria-label","13100 views")')
    b.wait_for_timeout(1300)
    assert '13,100' not in b.locator('body').inner_text()
    click('#pause')
    check('13,100')
    x.eval_on_selector('a','a=>a.removeAttribute("href")')
    check('无法确认账号')
    assert '13,100' not in b.locator('body').inner_text()
    x.eval_on_selector('a','a=>a.href="/alice"')
    x.eval_on_selector('.views','e=>e.setAttribute("aria-label","13500 views")')
    check('@alice')
    click('[data-tab=rank]')
    check('13,500')
    x.eval_on_selector('a','a=>a.href="/bob"')
    check('@bob')
    b.wait_for_timeout(1200)
    assert not b.evaluate("chrome.storage.local.get('posts:bob')"), 'old account data leaked'
    x.evaluate('s=>document.body.innerHTML=s',fixture('bob'))
    click('[data-tab=rank]')
    click('[data-kind=views]')
    check('@other')
    check('灰 V')
    assert '@writer' not in b.locator('body').inner_text()
    snap('bob')
    x.evaluate('s=>document.querySelector("main").innerHTML=s',post('writer',1,'Gold')+post('ambiguous',4,'Verified account'))
    check('金 V')
    check('未知')
    click('[data-tab=compare]')
    check('暂无可比较')
    click('[data-tab=rank]')
    x.evaluate('s=>document.querySelector("main").insertAdjacentHTML("beforeend",s)','<div style="height:900px"></div>'+post("scroll",5))
    b.wait_for_timeout(1300)
    check('@scroll')
    click('#sampleOptions>summary')
    option('depth','visible')
    assert '@scroll' not in b.locator('body').inner_text()
    click('#sampleOptions>summary')
    x.evaluate('scrollTo(0,document.body.scrollHeight)')
    check('@scroll')
    x.evaluate('scrollTo(0,0)')
    click('#pause')
    check('已暂停')
    click('[data-tab=settings]')
    b.evaluate("chrome.storage.session.set({'follow:bob':{at:1},'follow:alice':{at:1}})")
    b.once('dialog',lambda d:d.dismiss())
    click('#clear')
    assert b.evaluate("chrome.storage.local.get('posts:bob')")
    b.once('dialog',lambda d:d.accept())
    b.on('dialog',lambda d: d.accept() if d.type=='alert' else None)
    click('#clear')
    wait_panel(b,"async()=>!(await chrome.storage.local.get('posts:bob'))['posts:bob']",polling=100)
    assert b.evaluate("chrome.storage.local.get('posts:alice')")
    wait_panel(b,"async()=>!(await chrome.storage.session.get('follow:bob'))['follow:bob']")
    assert b.evaluate("chrome.storage.session.get('follow:alice')")
    click('#pause')
    click('[data-tab=rank]')
    cdp=c.new_cdp_session(x)
    cdp.send('Page.reload',{'ignoreCache':True})
    check('@alice')
    click('[data-tab=rank]')
    check('@writer')
    assert '@other' not in b.locator('body').inner_text()
    c.close()
    c,b,x=launch()
    check('@alice')
    click('[data-tab=rank]')
    check('1/2')
    other=c.new_page()
    other.route('https://x.com/home',lambda r:r.fulfill(content_type='text/html',body=fixture('bob')))
    other.goto('https://x.com/home')
    check('@bob')
    click('[data-tab=rank]')
    click('[data-kind=views]')
    check('@other')
    # Both accounts saw writer. Only Alice saw plain and obtained writer's followers.
    assert '@plain' not in b.locator('body').inner_text()
    assert all(row['followers'] is None for row in b.evaluate("chrome.storage.local.get('posts:bob')")['posts:bob'])
    x.bring_to_front()
    check('@alice')
    click('[data-tab=rank]')
    check('@writer')
    assert '@other' not in b.locator('body').inner_text()
    x.eval_on_selector('[role=tab]',"e=>e.textContent='For you'")
    check('推荐')
    x.evaluate("history.pushState(null,'','/search?q=test')")
    check('搜索')
    x.evaluate("history.pushState(null,'','/writer/status/1')")
    check('详情')
    x.evaluate('''()=>{document.querySelectorAll('article')[1].__reactFiber$reply={memoizedProps:{tweet:{rest_id:'2',legacy:{in_reply_to_status_id_str:'1'},user:{screen_name:'plain'}}}};
       document.querySelector('main').append(document.createElement('span'));}''')
    check('已读直接回复 1')
    click('[data-tab=rank]')
    click('#sampleOptions>summary')
    option('source','profile')
    click('[data-tab=context]')
    check('已读直接回复 1')
    click('[data-tab=rank]')
    click('#sampleOptions>summary')
    option('source','')
    click('[data-tab=context]')
    click('[data-post="1"]')
    check('收起依据')
    assert b.locator('.pid').first.get_attribute('href')=='https://x.com/writer/status/1'
    click('[data-post="1"]')
    b.evaluate('''async()=>{
      const key='posts:alice', rows=(await chrome.storage.local.get(key))[key]
      await chrome.storage.local.set({[key]:[...rows,...[{toString:null},'"><img id=unsafe-test>'].map(verifiedType=>({...rows[0],postId:'917',verifiedType}))]})
    }''')
    b.wait_for_timeout(300)
    assert not b.locator('#unsafe-test,[data-post="917"]').count()
    b.bring_to_front()
    check('请打开 X')
    b.locator('#pause').hover()
    b.evaluate('''()=>{
      window.__panelAnimation=[]
      document.querySelector('#panel').addEventListener('animationstart',()=>{
        window.__panelAnimation.push(document.querySelector('#panel').getAnimations().length)
      },{once:true})
    }''')
    b.locator('[data-home-tab=settings]:visible, [data-tab=settings]:visible').click()
    wait_panel(b,"()=>window.__panelAnimation.length===1")
    b.wait_for_timeout(300)
    assert b.locator('#panel').evaluate('''el=>({
      animations:window.__panelAnimation,
      opacity:getComputedStyle(el).opacity,
    })''')=={'animations':[1],'opacity':'1'}
    click('#pause')
    wait_panel(b,"()=>!document.querySelector('#clearAll').disabled")
    click('#storageOptions>summary')
    b.wait_for_timeout(350)
    b.locator('#clearAll').scroll_into_view_if_needed()
    snap('clear-all')
    b.evaluate('''async()=>{
      const {settings}=await chrome.storage.local.get('settings');
      const malicious='"><img id=unsafe-test onerror=alert(1)>';
      await chrome.storage.local.set({settings:{...settings,skin:malicious,days:malicious,speeds:[1,2,malicious],filter:{views:malicious}}})
    }''')
    wait_panel(b,"()=>document.querySelector('#days').value==='90'")
    assert not b.locator('#unsafe-test').count()
    b.on('dialog',lambda d:d.accept())
    click('#clearAll')
    wait_panel(b,"async()=>!Object.keys(await chrome.storage.local.get(null)).some(k=>/^(posts|people|total):|^observations$/.test(k))")
    wait_panel(b,"async()=>!Object.keys(await chrome.storage.session.get(null)).some(k=>k.startsWith('follow:'))")
    c.close()
    print('offline regression passed')
