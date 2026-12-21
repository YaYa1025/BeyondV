"""Offline home smoke test on a disposable Edge profile. No live X requests."""
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[1]
build = root/'extension/.output/chrome-mv3'
out = root/'verify/screens/home'
out.mkdir(exist_ok=True)
html = """<meta charset="utf-8"><a data-testid="AppTabBar_Profile_Link" href="/alice">Profile</a>
<div data-testid="SideNav_AccountSwitcher_Button"><img src="https://pbs.twimg.com/profile_images/1/44.jpg">小满<br>@alice</div>
<main data-testid="primaryColumn"></main>"""

def route(r):
    url = r.request.url
    if url.startswith('chrome-extension://'):
        return r.continue_()
    if url == 'https://x.com/home':
        return r.fulfill(content_type='text/html', body=html)
    if url.startswith('https://pbs.twimg.com/profile_images/1/') and url.split('/')[-1] in ('44.jpg','68.jpg','32.jpg','22.jpg'):
        key={'44.jpg':'d8dab29a5736','68.jpg':'f07b84f12ef1','32.jpg':'a634d4f02fe5','22.jpg':'9aac54d62e72'}[url.split('/')[-1]]
        photo=next((root/'artifacts').glob('*/_blobs/'+key+'*.jpg'))
        return r.fulfill(path=photo,headers={'access-control-allow-origin':'*'})
    r.abort()

with TemporaryDirectory() as profile, sync_playwright() as pw:
    ctx=pw.chromium.launch_persistent_context(profile,channel='msedge',headless=True,locale='zh-CN',
        viewport={'width':390,'height':850},args=[f'--disable-extensions-except={build}',f'--load-extension={build}',
        '--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND','--no-proxy-server'])
    ctx.route('**/*',route)
    sw=ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker')
    b=ctx.pages[0]
    errors=[]
    b.on('pageerror',lambda e: errors.append(str(e)))
    b.set_default_timeout(5000)
    x=ctx.new_page()
    x.goto('https://x.com/home')
    b.goto(sw.url.rsplit('/',1)[0]+'/popup.html?panel')
    def snap(name):
        b.wait_for_timeout(350)
        b.screenshot(path=out/(name+'.png'),full_page=True,animations='disabled')
        assert b.evaluate('document.documentElement.scrollWidth<=innerWidth && panel.scrollWidth<=panel.clientWidth')
    expect(b.locator('#scanLists')).to_be_enabled()
    snap('empty')
    expect(b.locator('.bv-owner img')).to_have_count(1)
    menu=x.locator('[data-testid=SideNav_AccountSwitcher_Button]')
    menu.evaluate('''el=>{el.innerHTML='<div style="background-image:url(https://pbs.twimg.com/profile_images/1/44.jpg)"></div>'}''')
    expect(b.locator('.bv-owner')).to_contain_text('@alice')
    expect(b.locator('.bv-owner .identity b')).to_have_text('@alice')
    expect(b.locator('.bv-owner img')).to_have_attribute('src','https://pbs.twimg.com/profile_images/1/44.jpg')
    profileLink=x.locator('[data-testid=AppTabBar_Profile_Link]')
    profileLink.evaluate("el=>el.href='/bob'")
    expect(b.locator('.bv-owner')).to_contain_text('@bob')
    expect(b.locator('.bv-owner img')).to_have_count(0,timeout=2000)
    menu.evaluate('''el=>{el.innerHTML='<img src="https://pbs.twimg.com/profile_images/1/68.jpg">'}''')
    expect(b.locator('.bv-owner img')).to_have_attribute('src','https://pbs.twimg.com/profile_images/1/68.jpg')
    # Reverse order: unlabelled photo changes before the confirmed account.
    menu.evaluate('''el=>{el.innerHTML='<img src="https://pbs.twimg.com/profile_images/1/22.jpg">'}''')
    expect(b.locator('.bv-owner img')).to_have_count(0,timeout=2400)
    profileLink.evaluate("el=>el.href='/alice'")
    expect(b.locator('.bv-owner img')).to_have_attribute('src','https://pbs.twimg.com/profile_images/1/22.jpg')
    expect(b.locator('.bv-owner')).to_contain_text('@alice')
    menu.evaluate('''el=>{el.innerHTML='<div data-testid="UserAvatar-Container-bob"><img src="https://pbs.twimg.com/profile_images/1/68.jpg"></div>'}''')
    expect(b.locator('.bv-owner img')).to_have_count(0)
    expect(b.locator('.bv-owner .face')).to_have_text('')
    menu.evaluate('''el=>{el.innerHTML='<img src="https://pbs.twimg.com/profile_images/1/44.jpg">小满<br>@alice'}''')
    expect(b.locator('.bv-owner img')).to_have_attribute('src','https://pbs.twimg.com/profile_images/1/44.jpg')
    b.evaluate("""async()=>{
      const rows=Array.from({length:1402},(_,i)=>({id:String(i+1),handle:'user'+i,name:'User '+i}));
      ['陈墨','橘子','Yuna'].forEach((name,i)=>Object.assign(rows[i],{name,handle:['chenmo','juzi','yuna'][i],
        avatar:'https://pbs.twimg.com/profile_images/1/'+[68,32,22][i]+'.jpg'}));
      await chrome.storage.local.set({'total:alice':{at:Date.now(),count:1284,approx:false},'relations:alice':[{at:Date.now(),followers:rows.slice(0,1284),following:[rows[1],...rows.slice(867)]}]});
    }""")
    expect(b.locator('.bv-pair strong')).to_have_text(['866','118'])
    expect(b.locator('.bv-counts strong')).to_have_text(['1,284','536','418'])
    expect(b.locator('.bv-row img')).to_have_count(4)
    snap('sidebar')
    b.locator('.bv-pair button').first.hover()
    snap('hover')
    b.mouse.move(1,1)
    for key,handle in [('notFollowedBack','chenmo'),('nonFollowback','user1284'),('mutual','juzi'),('following','juzi'),('followers','chenmo')]:
        b.locator('.bv-home [data-category='+key+']').first.click()
        expect(b.locator('.categoryTile[data-category='+key+']')).to_have_attribute('aria-pressed','true')
        expect(b.locator('[data-person='+handle+']').first).to_be_visible()
        snap(key)
        b.locator('.go-home').click()
    b.evaluate("""async()=>{
      const at=Date.now(),now=new Date(at).toISOString();
      const posts=['chenmo','juzi','yuna'].map((username,i)=>({
        username,avatar:'https://pbs.twimg.com/profile_images/1/'+[68,32,22][i]+'.jpg',postId:String(i+1),authorId:String(i+1),sampledAt:now,createdAt:new Date(at-120000).toISOString(),
        reach:{following:3},source:'following',verifiedType:i===1?'none':'blue',followers:500+i,
        views:[8520,3150,1260][i],likes:38,replies:3,retweets:5,replyTotal:3,repliesRead:0,duplicateRender:false,
        excerpt:['周末去海边散步，带回一卷胶片。','新的一天，从一杯咖啡开始。','设计手记'][i]
      }));
      const events=posts.map((p,i)=>({tweetId:p.postId,kind:'reply',direction:'inbound',createdAt:at-60000,
        authorId:p.authorId,authorHandle:p.username,authorName:p.username,targetId:'99',targetHandle:'alice',
        authorAvatar:'https://pbs.twimg.com/profile_images/1/'+[68,32,22][i]+'.jpg'}));
      await chrome.storage.local.set({'posts:alice':posts,'interactions:alice':{at,events,complete:true}});
    }""")
    for tab in ['analysis','compare','settings','rank']:
        b.locator('.bv-home [data-home-tab='+tab+']').click()
        expect(b.locator('.go-home .mark')).to_be_visible()
        if tab=='compare': expect(b.locator('.comparison')).to_be_visible()
        if tab=='analysis': expect(b.locator('.circleSelf img')).to_be_visible()
        snap(tab)
        b.set_viewport_size({'width':320,'height':700})
        snap(tab+'-320')
        if tab=='analysis':
            for sub in ['tree','valuation','fun','changes','timeline']:
                b.locator('[data-analysis='+sub+']').click()
                snap(sub)
        if tab=='settings':
            b.locator('#alerts>summary').click()
            snap('alerts')
        b.set_viewport_size({'width':390,'height':850})
        expect(b.locator('.dock .on')).to_have_attribute('data-tab',tab)
        b.locator('.go-home').click()
    b.mouse.move(1,1)
    b.locator('#pause').click()
    expect(b.locator('#scanLists')).to_be_disabled()
    expect(b.locator('[data-backfollow]').first).to_be_disabled()
    b.locator('#pause').click()
    expect(b.locator('#scanLists')).to_be_enabled()
    b.set_viewport_size({'width':320,'height':700})
    b.evaluate("""async()=>{
      const key='relations:alice',data=await chrome.storage.local.get(key);
      Object.assign(data[key][0].followers[0],{name:'A very long name that should be truncated',avatar:'https://pbs.twimg.com/profile_images/1/missing.jpg'});
      await chrome.storage.local.set(data);
    }""")
    expect(b.locator('.bv-row img')).to_have_count(3)
    snap('narrow')
    b.evaluate('''async()=>{
      const at=Date.now();
      const key='relations:alice',data=await chrome.storage.local.get(key);
      data[key][0].at=at-86400000;
      await chrome.storage.local.set({...data,'partial:alice':[{at,followers:[],following:[]}]});
    }''')
    expect(b.locator('.bv-time')).to_contain_text('名单截至 '+b.evaluate("new Date(Date.now()-86400000).toLocaleDateString('zh-CN')"))
    expect(b.locator('.bv-hint')).to_contain_text('名单未完整读取')
    b.evaluate("""async()=>{
      const at=Date.now();
      await chrome.storage.local.remove('relations:alice');
      await chrome.storage.local.set({'total:alice':{at,count:1000,approx:false},'partial:alice':[{at,reportedFollowing:50,
        followers:[{id:'1',handle:'known',mutual:true}],following:[]}]});
    }""")
    expect(b.locator('.bv-mutual')).to_be_visible()
    expect(b.locator('[data-backfollow]')).to_have_count(0)
    expect(b.locator('.bv-counts strong')).to_have_text(['1,000','50','1'])
    snap('partial')
    b.locator('.bv-home [data-category=followers]').first.click()
    snap('details')
    b.locator('.go-home').click()
    b.evaluate("chrome.storage.local.set({settings:{language:'en',theme:'dark'}})")
    expect(b.locator('#scanLists')).to_have_text('Refresh')
    snap('english')
    b.locator('#scanLists').click()
    expect(b.locator('.bv-hint, .scanStatus').last).not_to_be_empty()
    assert not errors,errors
    ctx.close()
    print('Home checks passed')
