"""Offline X startup with an isolated extension. All non-extension requests are intercepted."""
from time import monotonic, sleep
def wait_panel(panel, expression, arg=None, polling=80):
    end=monotonic()+7
    while not panel.evaluate(expression,arg):
        if monotonic()>end: raise AssertionError(expression)
        sleep(polling/1000)

from pathlib import Path
from playwright.sync_api import sync_playwright, expect
import tempfile
from time import perf_counter
import json
from urllib.parse import parse_qs, urlsplit

root = Path(__file__).resolve().parents[1]
import os
ext = Path(os.environ.get('BEYONDV_EXTENSION', root/'extension/.output/chrome-mv3'))
screens = Path(os.environ.get('BEYONDV_SCREENS',root/'verify/screens'))
def viewer(name):
    return f'<a data-testid="AppTabBar_Profile_Link" href="/{name}">Profile</a>'
def cell(name,blue):
    badge='<svg><use href="#icon-verified-premium-color"></use></svg>' if blue else ''
    if name=='nova':
        return f'<div role="button"><a href="/nova">Nova</a>{badge}<div><a href="/nova">@nova</a><span>Follows you</span></div><p>See <a href="/other">@other</a></p><button>Follow back</button></div>'
    ident={'mira':1,'jo':2,'luna':3}.get(name,4)
    return f'<div data-testid="UserCell" ><a href="/{name}">{name.title()}</a>{badge}<span data-testid="userFollowIndicator">Follows you</span><button data-testid="{ident}-follow">Follow back</button></div>'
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
    scan_round=0
    unfollow_round=0
    scans=[]
    def member(ident,name,following=False):
        state='unfollow' if following else 'follow'
        indicator='' if name in ('other','other2') and scan_round!=3 else '<span data-testid="userFollowIndicator">Follows you</span>'
        return f'<div data-testid="UserCell"><a href="/{name}">@{name}</a>{indicator}<button data-testid="{ident}-{state}">Action</button></div>'
    home_user='startup'
    boot=[]
    first_pages=[]
    calls=[]
    api_calls=[]
    lifecycle_calls=[]
    switch_started=threading.Event()
    switch_release=threading.Event()
    empty_modes={'empty_rest':False,'empty_graph':False}
    cursor_modes={'rest_missing':False,'graph_missing':False}
    exact_modes={'graph_exact':False}
    retry_state={'fail':True}
    interaction_modes={}
    account_ids={}
    id_accounts={}
    fixed_account_ids={
        'mira':'1','jo':'2','nova':'3','other':'4','plain':'5',
        'followonly':'55','takeover':'66','midswitch':'67',
        'pauseback':'70','tabback':'71','switchback':'72','credback':'73',
        'winback':'74',
        'bad':'80','stayaction':'81','leave':'82','rollback':'99',
    }
    relationship_state={}
    action_modes={
        'jo':'no-confirm','rollback':'http-500',
        'pauseback':'delay','tabback':'delay','switchback':'delay','credback':'delay',
        'winback':'delay',
    }
    action_events={}
    def action_event(name):
        return action_events.setdefault(name,{
            'started':threading.Event(),
            'release':threading.Event(),
        })
    def relation_for(viewer,name,default_following=False,default_followed_by=False):
        key=(viewer.lower(),name.lower())
        if key not in relationship_state:
            if name=='mira':
                relationship_state[key]={'following':False,'followed_by':True}
            elif name in ('jo','nova'):
                relationship_state[key]={'following':False,'followed_by':True}
            elif name=='followonly':
                relationship_state[key]={'following':False,'followed_by':False}
            elif name in ('pauseback','tabback','switchback','credback','takeover','midswitch','winback'):
                relationship_state[key]={'following':False,'followed_by':False}
            elif name=='bad':
                relationship_state[key]={'following':True,'followed_by':False}
            elif name=='rollback':
                relationship_state[key]={'following':False,'followed_by':True}
            else:
                relationship_state[key]={
                    'following':default_following,
                    'followed_by':default_followed_by,
                }
        return relationship_state[key]
    def account_id(account):
        if account in fixed_account_ids:
            account_ids[account]=fixed_account_ids[account]
        elif account not in account_ids:
            account_ids[account]=str(900000+len(account_ids)+1)
        ident=account_ids[account]
        id_accounts[ident]=account
        return ident
    def profile_spec(account):
        totals={
            'startup':(8320,0),
            'middle':(189,1),
            'overflow':(251,1),
            'pinned':(200,1),
            'retrypage':(2,1),
            'prefix':(3291,1),
            'quiet':(3291,1),
            'fallback':(2,1),
            'blocked':(3291,3),
            'recovered':(1,1),
            'bothdown':(3291,3),
            'cut':(3288,2),
            'batch':(40,1),
            'large':(3282,1),
            'alice':(12345,1),
            'actionuser':(0,1),
            'bob':(0,0),
            'empty_rest':(3,1),
            'empty_graph':(5,1),
            'graph_exact':(2,1),
            'cursor_gap':(2,1),
            'legacyuser':(1,3),
            'lifecyclea':(2,1),
            'lifecycleb':(1,0),
            'spaflow':(1,1),
            'privacyflow':(1,1),
            'ownera':(1,0),
            'inlineflow':(1,0),
            'interactnine':(0,0),
            'interactbad':(0,0),
            'interactjson':(0,0),
            'interactpage':(0,0),
            'interactevents':(0,0),
        }
        if account=='listuser':
            return (0 if scan_round in (4,5,6) else 2),2
        if account=='unfollowuser':
            return (1 if unfollow_round else 2),2
        return totals.get(account,(0,0))
    def api_user(ident,handle,*,blue=None,following=False,followed_by=True,zero=False):
        number=int(ident)
        verified=(number%2==0) if blue is None else blue
        return {
            'rest_id':str(ident),
            'core':{'screen_name':handle,'name':handle.title()},
            'legacy':{
                'screen_name':handle,
                'name':handle.title(),
                'friends_count':0 if zero else 1,
                'followers_count':10,
                'following':following,
                'followed_by':followed_by,
                'is_blue_verified':verified,
            },
            'is_blue_verified':verified,
            'relationship_perspectives':{'following':following,'followed_by':followed_by},
            'relationship_counts':{'following':0 if zero else 1,'followers':10},
        }
    def numbered_users(kind,total,cursor,prefix='q',page_size=200):
        start=0 if cursor in ('','-1') else int(cursor)
        end=min(total,start+page_size)
        users=[
            api_user(i,f'{prefix}{i}',blue=(i%2==0),
                     following=(kind=='following'),
                     followed_by=(kind=='followers' or i==1))
            for i in range(start+1,end+1)
        ]
        return users,('0' if end>=total else str(end))
    def lists_users(kind):
        if kind=='followers':
            if scan_round==0:
                return [api_user(2,'friend',blue=True,following=True,followed_by=False),
                        api_user(1,'oldfan',blue=False,following=False,followed_by=True)]
            if scan_round in (1,3):
                return [api_user(2,'friend',blue=True,following=True,followed_by=False),
                        api_user(3,'newfan',blue=True,following=False,followed_by=True)]
            if scan_round==6:
                return []
            return [api_user(2,'friend',blue=True,following=True,followed_by=False)]
        return [api_user(2,'friend',blue=True,following=True,followed_by=True),
                api_user(4,'other',blue=True,following=True,followed_by=False)]
    def unfollow_users(kind):
        stay=api_user(2,'stay',blue=True,following=True,followed_by=True)
        if kind=='followers':
            if not unfollow_round:
                return [
                    stay,
                    api_user(82,'leave',blue=False,following=True,followed_by=True),
                ]
            return [stay]
        return [
            stay,
            api_user(82,'leave',blue=False,following=True,followed_by=unfollow_round==0),
        ]
    def rest_spec(kind,account,cursor):
        if account.startswith('interact'):
            return 200,[],'0'
        if account in ('spaflow','privacyflow'):
            if kind=='followers':
                return 200,[api_user(1,'fan1',blue=False,following=False,followed_by=True)],'0'
            return 200,[api_user(2,'follow1',blue=False,following=True,followed_by=True)],'0'
        if account=='lifecyclea':
            if kind=='followers':
                if cursor in ('','-1'):
                    return 200,[api_user(1,'coldfan',blue=False,following=False,followed_by=True)],'next'
                switch_started.set()
                switch_release.wait(15)
                return 500,[],None
            return 200,[api_user(2,'coldfollow',blue=False,following=True,followed_by=True)],'0'
        if kind=='followers':
            if account=='middle':
                return 200,*numbered_users(kind,189,cursor)
            if account=='pinned':
                return 200,*numbered_users(kind,200,cursor,page_size=100)
            if account=='retrypage':
                if cursor in ('','-1'):
                    return 200,[api_user(1,'retry1',blue=False,following=False,followed_by=True)],'1'
                return 200,[api_user(2,'retry2',blue=True,following=True,followed_by=True)],'0'
            if account in ('prefix','quiet'):
                return 200,*numbered_users(kind,3291,cursor)
            if account=='large':
                return 200,*numbered_users(kind,3282,cursor,prefix='p')
            if account=='batch':
                if cursor in ('','-1'):
                    users=[api_user(i,f'f{i}',blue=(i%2==0),following=False,followed_by=True) for i in range(1,15)]
                    return 200,users,'14'
                users=[api_user(i,f'f{i}',blue=(i%2==0),following=False,followed_by=True) for i in range(15,41)]
                return 200,users,'0'
            if account=='overflow':
                if cursor in ('','-1'):
                    users=[api_user(i,f'q{i}',blue=(i%2==0),following=False,followed_by=True) for i in range(1,201)]
                    return 200,users,'200'
                return 500,[],None
            if account=='empty_rest':
                if empty_modes['empty_rest']:
                    return 200,[],'0'
                return 200,*numbered_users(kind,3,cursor,prefix='er')
            if account=='empty_graph':
                if empty_modes['empty_graph']:
                    return 200,[api_user(1,'partial1',blue=True,following=False,followed_by=True),
                                api_user(2,'partial2',blue=False,following=False,followed_by=True)],'next'
                return 200,*numbered_users(kind,5,cursor,prefix='eg')
            if account=='graph_exact':
                if exact_modes['graph_exact']:
                    return 500,[],None
                return 200,[api_user(1,'exactold1',blue=False,following=False,followed_by=True),
                            api_user(2,'exactold2',blue=True,following=True,followed_by=True)],'0'
            if account=='cursor_gap':
                if cursor_modes['rest_missing']:
                    return 200,[api_user(3,'restpartial',blue=True,following=False,followed_by=True)],None
                return 200,[api_user(1,'gap1',blue=False,following=False,followed_by=True),
                            api_user(2,'gap2',blue=True,following=True,followed_by=True)],'0'
            if account=='fallback':
                if cursor in ('','-1'):
                    return 200,[api_user(2,'friend',blue=True,following=False,followed_by=True),
                                api_user(9,'byname',blue=False,following=False,followed_by=True)],'next'
                return 500,[],None
            if account=='blocked':
                if cursor in ('','-1'):
                    return 200,[api_user(2,'friend',blue=True,following=False,followed_by=True),
                                api_user(5,'plain',blue=False,following=False,followed_by=True)],'next'
                return 500,[],None
            if account=='recovered':
                return 200,[api_user(2,'friend',blue=True,following=True,followed_by=True)],'0'
            if account=='bothdown':
                return 500,[],None
            if account=='cut':
                if cursor in ('','-1'):
                    return 200,[api_user(2,'friend',blue=True,following=True,followed_by=True),
                                api_user(2,'stale',blue=True,following=True,followed_by=True)],'next'
                return 500,[],None
            if account=='alice':
                if cursor in ('','-1'):
                    return 200,[api_user(1,'mira',blue=True,following=False,followed_by=True),
                                api_user(2,'jo',blue=False,following=False,followed_by=True),
                                api_user(3,'nova',blue=True,following=False,followed_by=True)],'next'
                return 500,[],None
            if account=='listuser':
                if scan_round==2:
                    sleep(2)
                    return 500,[],None
                if scan_round in (4,5):
                    return 500,[],None
                if scan_round==3:
                    return 500,[],None
                if scan_round in (0,1):
                    sleep(1.2)
                return 200,lists_users(kind),'0'
            if account=='unfollowuser':
                return 200,unfollow_users(kind),'0'
            if account=='actionuser':
                if kind=='following':
                    status=relation_for('actionuser','bad',True,False)
                    return 200,[api_user(80,'bad',blue=False,
                                        following=status['following'],
                                        followed_by=status['followed_by'],zero=True)],'0'
                return 200,[],'0'
            if account=='legacyuser':
                return 200,[api_user(2,'stay',blue=False,following=True,followed_by=True)],'0'
            if account=='inlineflow':
                if kind=='followers':
                    return 200,[api_user(2,'inlinefriend',blue=True,following=True,followed_by=True)],'0'
                return 200,[],'0'
        else:
            if account in ('middle','pinned','prefix','quiet','large'):
                total=1
                return 200,*numbered_users(kind,total,cursor,prefix=('p' if account=='large' else 'q'))
            if account=='batch':
                return 200,[api_user(1,'f1',blue=False,following=True,followed_by=True)],'0'
            if account=='overflow':
                return 200,[api_user(1,'q1',blue=False,following=True,followed_by=True)],'0'
            if account=='retrypage':
                return 200,[api_user(3,'retryfollow',blue=False,following=True,followed_by=True)],'0'
            if account in ('fallback','recovered'):
                return 200,[api_user(2,'friend',blue=True,following=True,followed_by=True)],'0'
            if account=='blocked':
                return 200,[api_user(2,'friend',blue=True,following=True,followed_by=True),
                            api_user(4,'other',blue=True,following=True,followed_by=False),
                            api_user(5,'plain',blue=False,following=True,followed_by=False)],'0'
            if account=='bothdown':
                return 500,[],None
            if account=='cut':
                return 200,[api_user(2,'friend',blue=True,following=True,followed_by=True),
                            api_user(4,'other',blue=True,following=True,followed_by=False,zero=True)],'0'
            if account in ('empty_rest','empty_graph'):
                return 200,[api_user(9,'keep1',blue=True,following=True,followed_by=True)],'0'
            if account=='graph_exact':
                return 200,[api_user(9,'exactfollow',blue=False,following=True,followed_by=True)],'0'
            if account=='cursor_gap':
                return 200,[api_user(2,'gap2',blue=True,following=True,followed_by=True)],'0'
            if account=='listuser':
                if scan_round in (2,4,5):
                    return 500,[],None
                if scan_round==3:
                    return 500,[],None
                return 200,lists_users(kind),'0'
            if account=='unfollowuser':
                return 200,unfollow_users(kind),'0'
            if account=='actionuser':
                if kind=='following':
                    status=relation_for('actionuser','bad',True,False)
                    return 200,[api_user(80,'bad',blue=False,
                                        following=status['following'],
                                        followed_by=status['followed_by'],zero=True)],'0'
                return 200,[],'0'
            if account=='legacyuser':
                return 200,[
                    api_user(2,'stay',blue=False,following=True,followed_by=True),
                    api_user(1,'gabriel',blue=True,following=True,followed_by=False),
                    api_user(3,'tunk',blue=False,following=True,followed_by=False),
                ],'0'
            if account=='inlineflow':
                return 200,[api_user(2,'inlinefriend',blue=True,following=True,followed_by=True)],'0'
        return 200,[],'0'
    def graph_spec(kind,account,cursor=''):
        if account.startswith('interact'):
            return 200,[],'0'
        if account=='listuser' and scan_round==3:
            return 200,lists_users(kind),'0'
        if account=='empty_graph' and empty_modes['empty_graph']:
            return 200,[],'0'
        if account=='graph_exact' and kind=='followers' and exact_modes['graph_exact']:
            if cursor in ('','-1'):
                return 200,[api_user(3,'exactnew1',blue=True,following=False,followed_by=True),
                            api_user(4,'exactnew2',blue=False,following=True,followed_by=True)],'next'
            if cursor=='next':
                return 200,[],'0'
        if account=='cursor_gap' and kind=='followers' and cursor_modes['graph_missing']:
            return 200,[api_user(4,'graphpartial',blue=False,following=False,followed_by=True)],None
        return 500,[],None
    def roster_response(users,bottom_cursor):
        entries=[
            {'entryId':'user-'+u['rest_id'],'content':{'itemContent':{'user_results':{'result':u}}}}
            for u in users
        ]
        if bottom_cursor is not None:
            entries.append({'entryId':'cursor-bottom-'+bottom_cursor,
                            'content':{'cursor':{'value':bottom_cursor},'cursorType':'Bottom'}})
        return {
            'data':{'user':{'result':{'timeline':{'timeline':{'instructions':[
                {'type':'TimelineAddEntries','entries':entries}
            ]}}}}}
        }
    def profile_response(account):
        total,following=profile_spec(account)
        relationship={
            'following':relation_for(home_user,account)['following'],
            'followed_by':relation_for(home_user,account)['followed_by'],
        }
        return {
            'data':{'user':{'result':{
                'rest_id':account_id(account),
                'core':{'screen_name':account,'name':account.title()},
                'relationship_counts':{'followers':total,'following':following},
                'relationship_perspectives':relationship,
                'legacy':{'screen_name':account,'name':account.title(),
                          'followers_count':total,'friends_count':following,
                          'following':relationship['following'],
                          'followed_by':relationship['followed_by']},
                'is_blue_verified':False,
            }}}}
    def interaction_response(operation,account,cursor=''):
        mode=interaction_modes.get(account,'ok')
        if mode=='invalid_response':
            return {}
        me_id=account_id(account)
        def user(ident,handle,blue=False):
            return {
                'rest_id':str(ident),
                'core':{'screen_name':handle,'name':handle.title()},
                'legacy':{'screen_name':handle,'name':handle.title()},
                'is_blue_verified':blue,
            }
        def tweet(ident,author,legacy=None,extra=None):
            row={
                'rest_id':str(ident),
                'core':{'user_results':{'result':author}},
                'legacy':{
                    'id_str':str(ident),
                    'created_at':'Mon Dec 21 00:00:00 +0000 2026',
                    'full_text':'fixture interaction '+str(ident),
                    **(legacy or {}),
                },
            }
            if extra: row.update(extra)
            return row
        me=user(me_id,account)
        page=0
        if cursor.startswith('p') and cursor[1:].isdigit():
            page=int(cursor[1:])
        if mode=='page_limit' and operation=='UserRepliesTimeline':
            entries=[{
                'entryId':'tweet-'+str(9000+page),
                'content':{'itemContent':{'tweet_results':{'result':
                    tweet(9000+page,user(4+page%7,'extra'+str(page%7+1)),
                          {'in_reply_to_screen_name':account,
                           'in_reply_to_user_id_str':str(me_id)})}}},
            }]
            bottom_cursor='p'+str(page+1)
        elif mode=='event_limit' and operation=='UserRepliesTimeline':
            entries=[]
            for index in range(6001):
                ident=20000+index
                extra_id=4+index%7
                entries.append({
                    'entryId':'tweet-'+str(ident),
                    'content':{'itemContent':{'tweet_results':{'result':
                        tweet(ident,user(extra_id,'extra'+str(index%7+1)),
                              {'in_reply_to_screen_name':account,
                               'in_reply_to_user_id_str':str(me_id)})}}},
                })
            bottom_cursor='0'
        elif operation=='UserRepliesTimeline':
            entries=[
                {'entryId':'tweet-801','content':{'itemContent':{'tweet_results':{'result':
                    tweet(801,user(2,'bob',True),{'in_reply_to_screen_name':account,
                        'in_reply_to_user_id_str':str(me_id)})}}}},
                {'entryId':'tweet-802','content':{'itemContent':{'tweet_results':{'result':
                    tweet(802,user(2,'bob',True),{'in_reply_to_screen_name':account,
                        'in_reply_to_user_id_str':str(me_id)})}}}},
                {'entryId':'tweet-803','content':{'itemContent':{'tweet_results':{'result':
                    tweet(803,user(3,'carol'),{'in_reply_to_screen_name':account,
                        'in_reply_to_user_id_str':str(me_id)})}}}},
            ]
            if account.startswith('interact'):
                for index in range(1,8):
                    entries.append({
                        'entryId':'tweet-'+str(830+index),
                        'content':{'itemContent':{'tweet_results':{'result':
                            tweet(830+index,user(3+index,'extra'+str(index)),
                                  {'in_reply_to_screen_name':account,
                                   'in_reply_to_user_id_str':str(me_id)})}}},
                    })
            bottom_cursor='0'
        elif operation=='UserOriginalsTimeline':
            entries=[
                {'entryId':'tweet-811','content':{'itemContent':{'tweet_results':{'result':
                    tweet(811,me,{'in_reply_to_screen_name':'bob','in_reply_to_user_id_str':'2'})}}}},
            ]
            bottom_cursor='0'
        elif operation=='NotificationsTimeline':
            entries=[
                {'entryId':'tweet-821','content':{'itemContent':{'tweet_results':{'result':
                    tweet(821,user(3,'carol'),{'entities':{'user_mentions':[
                        {'id_str':str(me_id),'screen_name':account,'name':account.title()}]}})}}}},
            ]
            bottom_cursor='0'
        else:
            entries=[]
            bottom_cursor='0'
        entries.append({'entryId':'cursor-bottom-'+bottom_cursor,'content':{
            'cursor':{'value':bottom_cursor},'cursorType':'Bottom'}})
        return {'data':{'timeline':{'instructions':[{'type':'TimelineAddEntries','entries':entries}]}}}
    session_boot="""<script>
window.__beyondvWire=[];
window.__beyondvHandshake=[];
window.__beyondvLastWire=null;
window.addEventListener('message',event=>{
  const data=event.data;
  if(data&&data.source==='beyondv') {
    window.__beyondvWire.push({
      type:data.type,dir:data.dir,ports:event.ports?event.ports.length:0,
      keys:Object.keys(data).sort()
    });
    if(data.type==='wire') window.__beyondvLastWire={...data};
  }
});
for(const name of ['beyondv-wire-bridge-hello','beyondv-wire-reader-ready','beyondv-wire-bridge-key']){
  window.addEventListener(name,event=>window.__beyondvHandshake.push({
    name,detail:String(event.detail||'').slice(0,16)
  }));
}
document.cookie='ct0=fixture; path=/';
window.__fixtureBootDone=false;
const fixtureAccount=(document.querySelector('[data-testid="AppTabBar_Profile_Link"]')?.getAttribute('href')||'')
  .split('/').filter(Boolean)[0]||'none';
const fixtureOwner=document.querySelector('meta[name="fixture-owner"]')?.getAttribute('content')||fixtureAccount;
fetch('/i/api/1.1/account/settings.json?fixture_account='+encodeURIComponent(fixtureOwner)+'&fixture_boot=1',{
  headers:{Authorization:'Bearer fixture','X-Csrf-Token':'fixture'}
}).catch(()=>{}).finally(()=>{window.__fixtureBootDone=true;});
</script>"""
    class Fixture(BaseHTTPRequestHandler):
        def send_json(self,status,payload):
            body=json.dumps(payload,separators=(',',':')).encode()
            self.send_response(status)
            self.send_header('Content-Type','application/json')
            self.send_header('Cache-Control','no-store')
            self.send_header('Content-Length',str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        def send_raw(self,status,body,content_type):
            data=body.encode()
            self.send_response(status)
            self.send_header('Content-Type',content_type)
            self.send_header('Cache-Control','no-store')
            self.send_header('Content-Length',str(len(data)))
            self.end_headers()
            self.wfile.write(data)
        def do_api(self,path,query):
            lifecycle_calls.append((path,self.headers.get('Authorization',''),self.headers.get('X-Csrf-Token','')))
            if path=='/i/api/1.1/account/settings.json':
                if query.get('fixture_boot',[''])[0]=='1':
                    api_calls.append(('page-boot','',''))
                account=query.get('fixture_account',[''])[0]
                self.send_json(200,{'screen_name':account} if account else {})
                return
            if path.startswith('/i/api/graphql/'):
                operation=path.rsplit('/',1)[-1]
                raw=query.get('variables',['{}'])[0]
                try:
                    variables=json.loads(raw)
                except Exception:
                    variables={}
                if operation=='UserByScreenName':
                    account=str(variables.get('screen_name','')).lower()
                    api_calls.append(('profile',account,''))
                    self.send_json(200,profile_response(account))
                    return
                if operation in ('Followers','Following'):
                    kind='followers' if operation=='Followers' else 'following'
                    account=id_accounts.get(str(variables.get('userId','')),'')
                    api_calls.append(('graphql-'+kind,account,str(variables.get('cursor',''))))
                    status,users,bottom_cursor=graph_spec(kind,account,str(variables.get('cursor','')))
                    self.send_json(status,roster_response(users,bottom_cursor) if status==200 else {})
                    return
                if operation in ('UserRepliesTimeline','UserOriginalsTimeline',
                                 'NotificationsTimeline','SearchTimeline'):
                    api_calls.append(('interaction-'+operation,home_user,
                                      str(variables.get('cursor',''))))
                    if operation=='SearchTimeline' and home_user=='prefix':
                        tx=self.headers.get('X-Client-Transaction-Id','')
                        # The local fixture has a shorter synthetic shell than production,
                        # but must prove the request was signed and uses the pathname only.
                        if len(tx)!=94:
                            self.send_json(404,{})
                            return
                    if operation=='SearchTimeline' and home_user=='retrypage':
                        self.send_json(404,{})
                        return
                    if interaction_modes.get(home_user)=='invalid_json':
                        self.send_raw(200,'not-json','text/plain; charset=utf-8')
                        return
                    self.send_json(200,interaction_response(
                        operation,home_user,str(variables.get('cursor',''))
                    ))
                    return
                self.send_json(500,{})
                return
            if path.startswith('/i/api/1.1/'):
                endpoint=path.rsplit('/',1)[-1]
                if endpoint not in ('list.json',):
                    self.send_json(500,{})
                    return
                path_kind='followers' if '/followers/' in path else 'following'
                account=id_accounts.get(query.get('user_id',[''])[0],'')
                cursor=query.get('cursor',['-1'])[0]
                api_calls.append((path_kind,account,cursor))
                if account=='retrypage' and path_kind=='followers' and cursor=='1' and retry_state['fail']:
                    retry_state['fail']=False
                    self.close_connection=True
                    return
                status,users,next_cursor=rest_spec(path_kind,account,cursor)
                if status!=200:
                    self.send_json(status,{})
                    return
                payload={'users':users}
                if next_cursor is not None:
                    payload.update(next_cursor=next_cursor,next_cursor_str=next_cursor)
                self.send_json(200,payload)
                return
            self.send_json(500,{})
        def do_POST(self):
            parsed=urlsplit(self.path)
            lifecycle_calls.append((
                parsed.path,
                self.headers.get('Authorization',''),
                self.headers.get('X-Csrf-Token',''),
            ))
            endpoints={
                '/i/api/1.1/friendships/create.json':'create',
                '/i/api/1.1/friendships/destroy.json':'destroy',
            }
            action=endpoints.get(parsed.path)
            if not action:
                self.send_json(500,{})
                return
            length=int(self.headers.get('Content-Length','0') or 0)
            raw=self.rfile.read(length).decode('utf-8','replace')
            form=parse_qs(raw)
            ident=form.get('user_id',[''])[0]
            api_calls.append((action,ident,''))
            name=id_accounts.get(ident,'')
            if not name:
                self.send_json(400,{'errors':[{'message':'unknown user'}]})
                return
            viewer=home_user
            mode=action_modes.get(name,'ok')
            if mode=='http-500':
                self.send_json(500,{'errors':[{'message':'fixture failure'}]})
                return
            if mode=='drop':
                self.close_connection=True
                return
            if mode.startswith('delay'):
                event=action_event(name)
                event['started'].set()
                event['release'].wait(15)
            if mode!='no-confirm':
                relation_for(viewer,name)
                relationship_state[(viewer.lower(),name.lower())]['following']=(action=='create')
            try:
                self.send_json(200,{
                    'id_str':ident,
                    'screen_name':name,
                    'following':relationship_state.get(
                        (viewer.lower(),name.lower()),{}
                    ).get('following',action=='create'),
                })
            except (BrokenPipeError,ConnectionResetError):
                pass
        def do_GET(self):
            parsed=urlsplit(self.path)
            if parsed.path.startswith('/i/api/'):
                self.do_api(parsed.path,parse_qs(parsed.query))
                return
            if self.path=='/i/jf/':
                body='<!doctype html><html><head><meta name="twitter-site-verification" content="AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8gISIjJCUmJygpKissLS4v">'
                body+='<script>var a={0:"ondemand.s"};var x=(f({})[e]||e)+"."+({0:"abc123"})</script></head><body>'
                curve='M0 0C1 2 3 4 5 6'+''.join('C1 2 3 4 5 6' for _ in range(15))
                for i in range(4):
                    body+=f'<svg id="loading-x-anim-{i}"><path d="M0 0"></path><path d="{curve}"></path></svg>'
                body+='</body></html>'
                self.send_response(200); self.send_header('Content-Type','text/html; charset=utf-8'); self.end_headers(); self.wfile.write(body.encode()); return
            if self.path.startswith('/responsive-web/client-web/ondemand.s.'):
                body='var w=[1,2,3];(w[13],16);(w[44],16);(w[33],16);'
                self.send_response(200); self.send_header('Content-Type','application/javascript'); self.send_header('Access-Control-Allow-Origin','*'); self.end_headers(); self.wfile.write(body.encode()); return
            if self.path=='/messages':
                body=viewer('none')+'<main></main>'
            elif self.path in ('/lifecyclea','/lifecycleb','/spaflow','/privacyflow'):
                name=self.path[1:]
                body=viewer(name)+f'<main><a href="/{name}/followers">1 Followers</a><a href="/{name}/following">1 Following</a></main>'
            elif self.path=='/ownera':
                body='<meta name="fixture-owner" content="ownerb">'+viewer('ownera')+'<main><a href="/ownera/followers">1 Followers</a></main>'
            elif self.path=='/inlineflow':
                state={'settings':{'remote':{'settings':{'screen_name':'inlineflow'}}}}
                body=viewer('inlineflow')+'<main><a href="/inlineflow/followers">1 Followers</a></main>'+'<script>window.__INITIAL_STATE__='+json.dumps(state,separators=(',',':'))+'</script>'
            elif self.path=='/home':
                owner='<meta name="fixture-owner" content="ownerb">' if home_user=='ownera' else ''
                body=owner+viewer(home_user)+'<main></main>'
                if home_user=='startup':
                    body+=f'<div style="height:1000px"></div><article data-testid="tweet"><a href="/writer/status/17"><time datetime="{now.isoformat()}">now</time></a><span aria-label="4200 views"></span></article>'
            elif self.path in ['/blocked','/recovered','/bothdown','/fallback']:
                name=self.path[1:]
                count=1 if name=='recovered' else 3291
                body=viewer(name)+f'<main><a href="/{name}/followers">{count} Followers</a><a href="/{name}/following">3 Following</a></main>'
            elif self.path in ['/blocked/followers','/recovered/followers','/bothdown/followers','/bothdown/following','/fallback/followers']:
                name=self.path.split('/')[1]
                first_pages.append(self.path)
                body=viewer(name)+'<main><div>Something went wrong</div><button>Retry</button></main>'
                if name=='recovered' and first_pages.count(self.path)==2:
                    body=viewer(name)+'<main>'+member(2,'friend',True)+'</main>'
            elif self.path=='/fallback/following':
                body=viewer('fallback')+'<main>'+member(2,'friend',True).replace('</a>', '</a><svg><use href="#icon-verified-premium-color"></use></svg>')+member(9,'oldname',True)+member(9,'newname',True)+'''
                <ul><li><div role="link"><a href="/byname">@byname</a><span>Follows you</span>
                <button data-slot="xds-button" aria-label="Following @byname">Following</button></div></li></ul>
                <button>Retry</button></main><script>
                const items=[{entryId:'user-2',content:{id:'2'}}];
                const users={2:{id_str:'2',screen_name:'friend',following:true}};
                const store={getState:()=>({entities:{users:{entities:users}}})};
                document.querySelector('[data-testid=UserCell]').__reactFiber$x={memoizedProps:{items,value:{store}}}
                </script>'''
            elif self.path in ['/blocked/following','/recovered/following']:
                name=self.path.split('/')[1]
                body=viewer(name)+'<main>'+member(2,'friend',True)+member(4,'other',True)+member(5,'plain',True)+'''</main><script>
                const items=[2,4,5].map(i=>({entryId:'user-'+i,content:{id:String(i)}}));
                const users={2:{id_str:'2',screen_name:'friend',following:true,followed_by:true,is_blue_verified:true},
                  4:{id_str:'4',screen_name:'other',following:true,followed_by:false,is_blue_verified:true},
                  5:{id_str:'5',screen_name:'plain',following:true,followed_by:location.pathname.startsWith('/blocked/'),is_blue_verified:false}};
                const store={getState:()=>({entities:{users:{entities:users}}})};
                document.querySelector('[data-testid=UserCell]').__reactFiber$x={memoizedProps:{items,value:{store}}}
                </script>'''
            elif self.path=='/cut':
                body=viewer('cut')+'<main><a href="/cut/followers">3288 Followers</a><a href="/cut/following">2 Following</a></main>'
            elif self.path=='/cut/followers':
                body=viewer('cut')+'<main>'+member(2,'friend',True)+member(4,'stale',True)+member(4,'changed',True)+'<div>Something went wrong</div><button>Retry</button></main>'
            elif self.path=='/cut/following':
                body=viewer('cut')+'<main>'+member(2,'friend',True)+member(4,'other',True)+'''</main><script>
                const items=[2,4].map(i=>({entryId:'user-'+i,content:{id:String(i)}}));
                const users={2:{id_str:'2',screen_name:'friend',following:true,followed_by:true},4:{id_str:'4',screen_name:'other',following:true,followed_by:false,friends_count:0}};
                const store={getState:()=>({entities:{users:{entities:users}}})};
                document.querySelector('[data-testid=UserCell]').__reactFiber$x={memoizedProps:{items,value:{store}}}
                </script>'''
            elif self.path in ('/quiet','/prefix','/pinned','/middle','/overflow'):
                name=self.path[1:]
                size={'pinned':200,'middle':189,'overflow':250}.get(name,3291)
                body=viewer(name)+f'<main><a href="/{name}/followers">{size} Followers</a><a href="/{name}/following">1 Following</a></main>'
            elif self.path in ('/quiet/following','/prefix/following','/pinned/following','/middle/following','/overflow/following'):
                body=viewer(self.path.split('/')[1])+'<main>'+member(1,'q1',True)+'</main>'
            elif self.path in ('/quiet/followers','/prefix/followers','/pinned/followers','/middle/followers','/overflow/followers'):
                body=viewer(self.path.split('/')[1])+'''<main style="height:5500px"><div data-testid="UserCell">row</div></main><script>
                const card=document.querySelector('[data-testid=UserCell]');
                function paint(first,last,header=false){
                  const items=[],users={};
                  if(header)items.push({entryId:'heading'});
                  for(let pos=first;pos<=last;pos++){
                    const i=name==='middle' && first===101 && (pos===101||pos>190)?pos-100:pos;
                    items.push({entryId:'user-'+i,content:{id:String(i)}});
                    users[i]={id_str:String(i),screen_name:'q'+i,followed_by:true,following:i===1,is_blue_verified:i%2===0};
                  }
                  const store={getState:()=>({entities:{users:{entities:users}}})};
                  const storeFiber={memoizedProps:{value:{store}}}
                  const itemsFiber={memoizedProps:{items},return:storeFiber}
                  let current=itemsFiber
                  for(let depth=0;depth<49;depth++) current={memoizedProps:{},return:current}
                  card.__reactFiber$x=itemsFiber
                }
                const name=location.pathname.split('/')[1];
                if(name==='overflow'){
                  paint(1,251);
                  card.insertAdjacentHTML('afterend','<button>Retry</button>');
                }else if(name==='pinned'||name==='middle'){
                  paint(1,100,true);
                  onscroll=()=>paint(101,200,true);
                }else{
                  paint(1,3099);
                  onscroll=()=>{if(scrollY>4000)name==='prefix'?paint(1,3291,true):paint(3100,3291)};
                }
                </script>'''
            elif self.path=='/batch':
                body=viewer('batch')+'<main><a href="/batch/followers">40 Followers</a><a href="/batch/following">1 Following</a></main>'
            elif self.path=='/batch/followers':
                body=viewer('batch')+'<main style="height:5500px">'+'''<ul><li><div role=link>card</div></li></ul></main><script>
                function paint(n){
                  const items=[],users={};
                  for(let i=1;i<=n;i++){
                    items.push({entryId:'user-'+i,content:{id:String(i),itemType:'TimelineUser'}});
                    users[i]={id_str:String(i),screen_name:'f'+i,followed_by:true,following:i===1,is_blue_verified:i%2===0};
                  }
                  const store={getState:()=>({entities:{users:{entities:users}}})};
                  document.querySelector('li>[role=link]').__reactFiber$x={memoizedProps:{items,value:{store}}}
                }
                paint(14);
                onscroll=document.onvisibilitychange=()=>{if(!document.hidden && scrollY>4000)paint(40)}
                </script>'''
            elif self.path=='/batch/following':
                body=viewer('batch')+'<main>'+member(1,'f1',True)+'</main>'
            elif self.path=='/large':
                body=viewer('large')+'<main><a href="/large/followers">3,282 粉丝</a><a href="/large/following">1 正在关注</a></main>'
            elif self.path=='/large/followers':
                body=viewer('large')+"""<main style="height:10000px;overflow-anchor:none"><section aria-label="时间线：粉丝"></section>
                <aside><div data-testid="UserCell"><a href="/suggested">@suggested</a><button data-testid="5000-follow"></button></div></aside></main>
                <script>
                let n=0;
                function paint(){
                  let html='';
                  for(let end=Math.min(3282,n+850);n<end;n++){
                    const badge=n%2?'':'<svg data-testid="icon-verified" aria-label="已认证账号" style="color:rgb(29,155,240);fill:currentColor"></svg>';
                    if(n===20){
                      html+='<button data-testid="UserCell"><a href="/p20">@p20</a>'+badge+
                        '<span data-testid="userFollowIndicator">Follows you</span><div dir="auto"><a href="/mentor">@mentor</a></div>'+
                        '<span role="button" data-testid="21-follow" aria-label="Follow back @p20">Follow back</span></button>';
                      continue;
                    }
                    if(n<17){
                      html+='<ul><li><div role="link"><a href="/p'+n+'">Name</a>'+badge+
                        '<span><a href="/p'+n+'">@p'+n+'</a><span>Follows you</span></span>'+
                        '<button data-slot="xds-button" aria-label="'+(n?'Follow back':'Following')+' @p'+n+'">'+(n?'Follow back':'Following')+'</button></div></li></ul>';
                      continue;
                    }
                    html+='<div data-testid="UserCell"><a href="/p'+n+'"><span>@p'+n+'</span></a>'+badge+
                      '<button data-testid="'+(n+1)+'-'+(n===0?'unfollow':'follow')+'">Action</button></div>';
                  }
                  if(html)document.querySelector('section').innerHTML=html;
                  document.querySelectorAll('li div[role=link]').forEach((el,i)=>{
                    const user={rest_id:String(i+1),core:{screen_name:'p'+i}};
                    el.__reactFiber$sample={return:{memoizedState:{next:{memoizedState:{snapshot:{data:{user_results:{result:{user}}}}}}}}};
                  });
                }
                const delayed=setTimeout(()=>{
                  paint();
                  document.querySelector('section').insertAdjacentHTML('beforeend',
                    '<section aria-label="Who to follow"><div data-testid="UserCell"><a href="/extra">@extra</a><button data-testid="4999-follow">Follow</button></div></section>');
                },1450);
                onscroll=()=>{if(!n){clearTimeout(delayed);n=850}paint()};
                </script>"""
            elif self.path=='/large/following':
                body=viewer('large')+'<main>'+member(1,'p0',True)+'</main>'
            elif self.path=='/startup':
                boot.append('total')
                body=viewer('startup')+'<main><a href="/startup/verified_followers">8,320 Followers</a></main>'
            elif self.path=='/startup/followers':
                boot.append('fans')
                body=viewer('startup')+'<main style="padding-top:1000px">'+cell('autofan',False)+'</main>'
            elif self.path=='/explore/tabs/trending':
                boot.append('trends')
                body=viewer('listuser' if scans else 'alice')+'<main><aside><div data-testid="trend"><span dir="ltr">unrelated</span></div></aside><section data-testid="primaryColumn"></section></main>'
                topics=['#Today','今日话题','Open source','Design']
                if boot.count('trends')==1: topics=['First']
                cards=''.join(f'<div data-testid="trend"><div dir="ltr">Trending in China</div><div dir="ltr"><span>{topic}</span></div><div>12K posts</div></div>' for topic in topics+topics[:1])
                if not scans:
                    cards='<a href="/search?q=%23Today&amp;src=trend_click">Today</a><a href="/search?q=unrelated">Other</a>'
                delay=3200 if boot.count('trends')==3 else 350
                body+='<script>setTimeout(()=>document.querySelector("section").innerHTML='+repr(cards)+','+str(delay)+')</script>'
            elif self.path.startswith('/listuser'):
                scans.append(self.path)
                if self.path=='/listuser':
                    count=0 if scan_round in (4,5,6) else 2
                    body=viewer('listuser')+f'<main><a href="/listuser/followers">{count} Followers</a><a href="/listuser/following">2 Following</a></main>'
                elif self.path=='/listuser/followers':
                    row=member(1,'oldfan') if not scan_round else member(3,'newfan')
                    body=viewer('listuser')+'<main style="height:2500px">'+member(2,'friend',True)+'</main>'
                    if scan_round==5:
                        body=viewer('listuser')+'<main><div data-testid="primaryColumn"></div><aside><div data-testid="emptyState">No followers</div></aside></main>'
                        body+='<script>setTimeout(()=>document.querySelector("[data-testid=primaryColumn]").innerHTML='+repr(row)+',1200)</script>'
                    elif scan_round==6:
                        body=viewer('listuser')+'<main><div data-testid="primaryColumn"><div data-testid="emptyState">No followers</div><div hidden>'+row+'</div></div><aside>'+row+'</aside></main>'
                    elif scan_round!=2:
                        body+='<script>onscroll=()=>document.querySelector("main").innerHTML='+repr(row)+'</script>'
                else:
                    body=viewer('listuser')+'<main>'+member(2,'friend' if scan_round<5 else 'other2',True)+member(4,'other',True)+'</main>'
            elif self.path=='/alice/following':
                body=viewer('alice')+'<main><button>Retry</button></main>'
            elif self.path in ['/alice','/bob','/slow']:
                name=self.path[1:]
                total='12,345' if name=='alice' else '0'
                if name=='slow':
                    import time
                    time.sleep(1)
                body=viewer(name)+f'<main><a href="/{name}/followers">{total} Followers</a><a href="/{name}/verified_followers">3 Verified Followers</a></main>'
            elif self.path in ['/mira','/jo','/rollback','/followonly','/takeover','/midswitch']:
                name=self.path[1:]
                label='Follow @mira (@jo)' if name=='jo' else 'Follow @'+name
                indicator='' if name=='followonly' else '<span data-testid="userFollowIndicator">Follows you</span>'
                persist="sessionStorage.setItem('clicked','1')" if name in ('mira','followonly') else ''
                body=viewer('alice')+f'''<main>
                <article><div data-testid="UserName"><span>@someone</span></div></article>
                <div hidden><div data-testid="UserName"><span>@hidden</span></div></div>
                <div data-testid="UserName"><span>@{name}</span>{indicator}</div>
                <button data-testid="42-follow" aria-label="{label}" onclick="setTimeout(()=>{persist},700);this.dataset.testid='42-unfollow'">Follow</button>
                <script>if(sessionStorage.clicked && ['/mira','/followonly'].includes(location.pathname)) document.querySelector('main button[data-testid]').dataset.testid='42-unfollow';</script></main>'''
            elif self.path.endswith('/followers'):
                name=self.path.split('/')[-2]
                calls.append(name)
                rows=cell('mira',True)+cell('jo',False) if name=='alice' else cell('sol',False)
                if name=='alice' and calls.count('alice')>1: rows=cell('luna',False)+cell('nova',True)+rows
                body=viewer('alice' if name=='wrong' else name)+'<main>'+rows+'</main>'
                if name=='alice':
                    body=body[:-7]+'<ul><li><div role="link"><a href="/wrongcard">@wrongcard</a><span>Follows you</span><button data-slot="xds-button" aria-label="Following @someone">Following</button></div></li></ul></main>'
                    body+='<script>document.querySelector("main").style.height="3000px";onscroll=()=>document.querySelector("main").innerHTML='+repr(cell('nova',True))+'</script>'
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
            self.wfile.write((body+session_boot).encode())
    server=ThreadingHTTPServer(('127.0.0.1',0),Fixture)
    tls=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    tls.load_cert_chain(pem)
    server.socket=tls.wrap_socket(server.socket,server_side=True)
    threading.Thread(target=server.serve_forever,daemon=True).start()
    c=p.chromium.launch_persistent_context(profile,channel='msedge',headless=True,locale='zh-CN',viewport={'width':365,'height':720},
      args=[f'--ignore-certificate-errors-spki-list={spki}',f'--disable-extensions-except={ext}',f'--load-extension={ext}','--disable-background-networking',
            f'--host-resolver-rules=MAP x.com 127.0.0.1:{server.server_port},MAP abs.twimg.com 127.0.0.1:{server.server_port},MAP * ~NOTFOUND','--no-proxy-server','--disable-quic'])
    sw=c.service_workers[0] if c.service_workers else c.wait_for_event('serviceworker')
    b=c.pages[0]
    x=c.new_page()
    x.goto('https://x.com/home')
    x.wait_for_function('window.__fixtureBootDone===true')
    assert api_calls==[('page-boot','','')], api_calls
    sw.evaluate('chrome.storage.local.set({syncEnabled:true,autoFollowers:true})')
    api_calls.clear()
    x.reload()
    x.wait_for_function('window.__fixtureBootDone===true')
    x.wait_for_timeout(3200)
    assert not boot and not calls,(boot,calls)
    assert api_calls==[('page-boot','','')],api_calls
    b.goto(sw.url.rsplit('/',1)[0]+'/popup.html')
    expect(b.locator('#status')).to_contain_text('@startup')
    def click(selector):
        # Progress can replace the entire panel between locating a button and dispatch.
        b.locator(selector).first.wait_for(state='attached')
        b.evaluate('selector=>document.querySelector(selector).click()',selector)
    def open_people():
        app=b.locator('#app')
        if 'at-home' in (app.get_attribute('class') or '').split():
            entry=b.locator('.bv-latest [data-category=followers]')
            entry.wait_for(state='visible',timeout=6000)
            entry.click()
        else:
            people=b.locator('[data-tab=people]')
            people.wait_for(state='visible',timeout=6000)
            people.click()
        expect(b.locator('[data-filter=all]')).to_be_visible(timeout=6000)
    def scan():
        expect(b.locator('#scanLists')).to_be_enabled(timeout=18000)
        click('#scanLists')
        expect(b.locator('#scanLists')).to_be_disabled(timeout=2000)
    def switch(name,quiet=True):
        global home_user
        before=len(api_calls)
        home_user=name
        x.goto('https://x.com/home',wait_until='domcontentloaded')
        x.wait_for_function('window.__fixtureBootDone===true')
        expect(b.locator('#status')).to_contain_text('@'+name)
        if quiet:
            x.wait_for_timeout(900)
            seen=api_calls[before:]
            assert seen==[('page-boot','','')],(name,seen)
        open_people()
    open_people()
    original_tab=b.evaluate("async()=> (await chrome.tabs.query({active:true,currentWindow:true}))[0].id")
    for name,size in [('middle',189),('overflow',251),('pinned',200),('retrypage',2),('prefix',3291)]:
        switch(name)
        scan()
        expect(b.locator('#scanLists')).to_be_enabled(timeout=25000)
        if name=='retrypage':
            state=b.evaluate(
                "async name=>await chrome.runtime.sendMessage({type:'scanStatus',account:name})",
                name,
            )
            assert state and state['busy'] is False and state['message']=='', (state,api_calls)
            assert api_calls.count(('followers','retrypage','1'))==2, api_calls
        expect(b.locator('[data-filter=all]')).to_have_text('全部 '+str(200 if name=='overflow' else size))
        result=b.evaluate("name=>chrome.storage.local.get('relations:'+name)",name)
        if name=='overflow':
            assert not result
            expect(b.locator('.scanStatus')).to_contain_text('名单不完整')
            partial=b.evaluate("chrome.storage.local.get('partial:overflow')")
            assert len(partial['partial:overflow'][0]['followers'])==200
        else:
            assert len(result['relations:'+name][0]['followers'])==size
    stored_interactions=b.evaluate(
        "chrome.storage.local.get(['interactions:prefix','interactions:retrypage'])"
    )
    assert stored_interactions['interactions:prefix']['complete'] is True
    assert len(stored_interactions['interactions:prefix']['events']) >= 4
    assert stored_interactions['interactions:retrypage']['complete'] is False
    assert '互动数据不完整' in stored_interactions['interactions:retrypage'].get('error','')
    assert all(row['direction'] in ('inbound','outbound')
               for row in stored_interactions['interactions:prefix']['events'])
    assert all(row['targetHandle'] != 'repost'
               for row in stored_interactions['interactions:prefix']['events'])

    # Interaction layout, ranking, and export must work beyond the first two
    # rows: nine users rank by total interactions, the ring stays capped at
    # eight non-overlapping avatars, CSV includes all nine, and PNG is valid.
    switch('interactnine')
    scan()
    expect(b.locator('#scanLists')).to_be_enabled(timeout=18000)
    click('[data-tab=analysis]')
    click('[data-analysis=circle]')
    expect(b.locator('.circleRanking .circleRow')).to_have_count(9)
    assert b.locator('.circleRow').evaluate_all(
        "els=>els.map(e=>e.querySelector('.circleTotal b').textContent.trim())"
    )==['3','2','1','1','1','1','1','1','1']
    geometry=b.locator('.circleNode').evaluate_all("""els=>els.map(el=>{
      const r=el.getBoundingClientRect();
      return {x:r.x,y:r.y,w:r.width,h:r.height};
    })""")
    assert len(geometry)==8,geometry
    for i,left in enumerate(geometry):
        for right in geometry[i+1:]:
            overlap=(left['x'] < right['x']+right['w'] and
                     right['x'] < left['x']+left['w'] and
                     left['y'] < right['y']+right['h'] and
                     right['y'] < left['y']+left['h'])
            assert not overlap,(left,right)
    with b.expect_download() as csv_download:
        b.locator('[data-circle-export=csv]').click()
    csv_lines=Path(csv_download.value.path()).read_text(encoding='utf-8-sig').splitlines()
    assert len(csv_lines)==10,csv_lines
    assert csv_lines[1].startswith('1,@bob,')
    assert any('@extra7' in line for line in csv_lines),csv_lines
    with b.expect_download() as png_download:
        b.locator('[data-circle-export=png]').click()
    png=Path(png_download.value.path()).read_bytes()
    assert png[:8]==b'\x89PNG\r\n\x1a\n'
    assert int.from_bytes(png[16:20],'big')==760
    assert int.from_bytes(png[20:24],'big')>1000
    assert len(png)>50000,len(png)

    # HTTP 200 with a non-timeline object must be invalid, preserve the prior
    # complete interaction store, and expose the incomplete warning in the UI.
    interaction_modes['interactbad']='invalid_response'
    switch('interactbad')
    scan()
    expect(b.locator('#scanLists')).to_be_enabled(timeout=18000)
    interaction_modes['interactbad']='ok'
    scan()
    expect(b.locator('#scanLists')).to_be_enabled(timeout=18000)
    good_bad=b.evaluate("chrome.storage.local.get('interactions:interactbad')")
    assert good_bad['interactions:interactbad']['complete'] is True
    assert len(good_bad['interactions:interactbad']['events'])>=9
    interaction_modes['interactbad']='invalid_response'
    scan()
    expect(b.locator('#scanLists')).to_be_enabled(timeout=18000)
    bad_saved=b.evaluate("chrome.storage.local.get('interactions:interactbad')")
    assert bad_saved['interactions:interactbad']['complete'] is False
    assert '异常内容' in bad_saved['interactions:interactbad']['error']
    assert len(bad_saved['interactions:interactbad']['events'])==len(good_bad['interactions:interactbad']['events'])
    click('[data-tab=analysis]')
    click('[data-analysis=circle]')
    expect(b.locator('.analysisBody .notice')).to_contain_text('异常内容')

    # Invalid JSON from X is also incomplete and must not replace old events.
    interaction_modes['interactjson']='invalid_json'
    switch('interactjson')
    scan()
    expect(b.locator('#scanLists')).to_be_enabled(timeout=18000)
    bad_json=b.evaluate("chrome.storage.local.get('interactions:interactjson')")
    assert bad_json['interactions:interactjson']['complete'] is False
    assert '异常内容' in bad_json['interactions:interactjson']['error']
    assert bad_json['interactions:interactjson']['events']==[]

    # A continuously advancing cursor hits maxPages=40 and is marked truncated,
    # while an oversized single page hits maxEvents=6000 and is likewise marked
    # incomplete instead of being silently accepted as a full history.
    switch('interactpage')
    scan()
    expect(b.locator('#scanLists')).to_be_enabled(timeout=18000)
    page_prior=b.evaluate("chrome.storage.local.get('interactions:interactpage')")
    assert len(page_prior['interactions:interactpage']['events'])>=9
    interaction_modes['interactpage']='page_limit'
    scan()
    expect(b.locator('#scanLists')).to_be_enabled(timeout=18000)
    page_saved=b.evaluate("chrome.storage.local.get('interactions:interactpage')")
    assert page_saved['interactions:interactpage']['complete'] is False
    assert '读取上限' in page_saved['interactions:interactpage']['error']
    assert any(row['tweetId']=='801' for row in page_saved['interactions:interactpage']['events'])
    assert len(page_saved['interactions:interactpage']['events'])==len(
        page_prior['interactions:interactpage']['events']
    )+40
    interaction_modes['interactevents']='event_limit'
    switch('interactevents')
    scan()
    expect(b.locator('#scanLists')).to_be_enabled(timeout=18000)
    event_saved=b.evaluate("chrome.storage.local.get('interactions:interactevents')")
    assert event_saved['interactions:interactevents']['complete'] is False
    assert '读取上限' in event_saved['interactions:interactevents']['error']
    assert len(event_saved['interactions:interactevents']['events'])==5000

    wire_messages=x.evaluate('()=>window.__beyondvWire')
    assert wire_messages, 'encrypted reader bridge produced no messages'
    assert all(
        row['type']=='wire' and row['ports']==0 and
        row['keys']==['data','dir','iv','source','type']
        for row in wire_messages
    ),wire_messages[:5]
    assert x.evaluate('()=>window.__beyondvHandshake.length')==0
    captured_wire=x.evaluate('()=>window.__beyondvLastWire')
    assert captured_wire and captured_wire.get('type')=='wire'
    x.evaluate("""wire=>{
        window.postMessage(wire,location.origin);
        window.postMessage({...wire,dir:wire.dir==='toReader'?'toBridge':'toReader'},location.origin);
        window.postMessage({...wire,iv:'AA'},location.origin);
        window.postMessage({...wire,data:'A'.repeat(12000100)},location.origin);
    }""",captured_wire)
    switch('quiet')
    opened=[]
    def record_page(page):
        opened.append(page)
    c.on('page',record_page)
    x.evaluate('''()=>{
        const t=document.createElement('textarea')
        document.body.append(t)
        t.value='正在写文案';t.focus();t.setSelectionRange(2,2)
        window.lostFocus=false
        t.onblur=()=>window.lostFocus=true
        window.beforeScan=[location.href,history.length,scrollY]
    }''')
    scan()
    expect(b.locator('#scanLists')).to_be_enabled(timeout=35000)
    assert not opened, len(opened)
    assert x.evaluate('''()=>{const t=document.querySelector('textarea')
        return !lostFocus && document.activeElement===t && t.value==='正在写文案' && t.selectionStart===2 &&
          !document.querySelector('iframe') && JSON.stringify(beforeScan)===JSON.stringify([location.href,history.length,scrollY])}''')
    expect(b.locator('[data-filter=all]')).to_have_text('全部 3291')
    expect(b.locator('[data-filter=blue]')).to_have_text('蓝 V 1645')
    expect(b.locator('[data-filter=none]')).to_have_text('非蓝 V 1646')
    assert len(b.evaluate("chrome.storage.local.get('relations:quiet')")['relations:quiet'][0]['followers'])==3291
    b.screenshot(path=screens/'quiet.png',animations='disabled')
    c.remove_listener('page',record_page)
    x.evaluate("document.querySelector('textarea').remove()")
    switch('fallback')
    scan()
    expect(b.locator('#scanLists')).to_be_enabled(timeout=18000)
    items=b.evaluate("async()=> (await chrome.storage.local.get('people:fallback'))['people:fallback']||[]")
    assert {p['handle']:p['badge'] for p in items}=={'friend':'blue','byname':'none'},items
    assert not b.evaluate("chrome.storage.local.get('relations:fallback')")
    switch('blocked')
    scan()
    expect(b.locator('#scanLists')).to_be_enabled(timeout=18000)
    expect(b.locator('#totalFans')).to_have_text('3,291')
    expect(b.locator('[data-filter=all]')).to_have_text('全部 2')
    assert not b.evaluate("chrome.storage.local.get('relations:blocked')")
    assert len(b.evaluate("chrome.storage.local.get('partial:blocked')")['partial:blocked'][0]['followers'])==2
    expect(b.locator('[data-person=other]')).to_have_count(0)
    for key,handle in [('blue','friend'),('none','plain')]:
        click('[data-filter='+key+']')
        expect(b.locator('.person')).to_contain_text('@'+handle)
    click('[data-filter=all]')
    b.screenshot(path=screens/'blocked.png',animations='disabled')
    switch('recovered')
    scan()
    expect(b.locator('#scanLists')).to_be_enabled(timeout=18000)
    assert len(b.evaluate("chrome.storage.local.get('relations:recovered')")['relations:recovered'][0]['followers'])==1
    switch('bothdown')
    scan()
    expect(b.locator('#scanLists')).to_be_enabled(timeout=18000)
    expect(b.locator('[data-filter=blue]')).to_have_text('蓝 V —')
    expect(b.locator('[data-filter=none]')).to_have_text('非蓝 V —')
    expect(b.locator('.person')).to_have_count(0)
    b.screenshot(path=screens/'bothdown.png',animations='disabled')
    switch('cut')
    scan()
    expect(b.locator('.scanStatus')).to_contain_text('名单不完整',timeout=21000)
    expect(b.locator('.scanStatus')).to_contain_text('http-500')
    click('[data-lists=open]')
    click('[data-group=outgoing]')
    expect(b.locator('.member')).to_contain_text('@other')
    click('[data-group=abnormal]')
    expect(b.locator('.member')).to_contain_text('@other')
    assert not b.evaluate("chrome.storage.local.get('relations:cut')")
    assert [p['handle'] for p in b.evaluate("async()=> (await chrome.storage.local.get('people:cut'))['people:cut']")]==['friend']
    b.wait_for_timeout(500)
    b.screenshot(path=screens/'cut.png',animations='disabled')
    assert b.evaluate("async()=> (await chrome.storage.local.get('partial:cut'))['partial:cut'][0].followers.length")==1
    switch('batch')
    scan()
    expect(b.locator('[data-filter=blue]')).to_contain_text('20',timeout=11000)
    expect(b.locator('#scanLists')).to_be_enabled(timeout=10000)
    b.wait_for_function("async()=>!!(await chrome.storage.local.get('relations:batch'))['relations:batch']",timeout=8000)
    assert len(b.evaluate("chrome.storage.local.get('relations:batch')")['relations:batch'][0]['followers'])==40
    assert b.evaluate("async()=> (await chrome.tabs.query({active:true,currentWindow:true}))[0].id") == original_tab
    switch('large')
    scan()
    expect(b.locator('[data-filter=blue]')).to_contain_text('1641',timeout=28000)
    assert not b.evaluate("async()=>(await chrome.storage.local.get('people:large'))['people:large'].some(p=>p.handle==='extra')")
    expect(b.locator('[data-filter=none]')).to_contain_text('1641')
    expect(b.locator('#scanLists')).to_be_enabled(timeout=15000)
    expect(b.locator('#totalFans')).to_have_text('3,282')
    assert len(b.evaluate("chrome.storage.local.get('relations:large')")['relations:large'][0]['followers'])==3282
    click('[data-filter=blue]')
    expect(b.locator('.person').first).to_be_visible()
    assert all(int(h[1:])%2==0 for h in b.locator('.person').evaluate_all('els=>els.map(e=>e.dataset.person)'))
    b.screenshot(path=screens/'large-blue.png',animations='disabled')
    click('[data-filter=none]')
    expect(b.locator('.person').first).to_be_visible()
    assert all(int(h[1:])%2==1 for h in b.locator('.person').evaluate_all('els=>els.map(e=>e.dataset.person)'))
    b.screenshot(path=screens/'large-plain.png',animations='disabled')
    boot.clear()
    switch('alice')
    b.wait_for_timeout(800)
    assert not boot and not calls
    scan()
    expect(b.locator('[data-person=mira]')).to_be_visible(timeout=18000)
    expect(b.locator('#totalFans')).to_have_text('12,345',timeout=15000)
    expect(b.locator('[data-person=nova]')).to_be_visible(timeout=4000)
    assert 'trends' not in boot
    assert not b.evaluate("chrome.storage.local.get('relations:alice')")
    assert any(kind=='followers' and account=='alice' for kind,account,_ in api_calls)
    assert b.locator('.unread').count()==3
    click('[data-lists=open]')
    click('[data-group=incoming]')
    expect(b.locator('.member').filter(has_text='@nova')).to_be_visible()
    b.wait_for_timeout(700)
    assert '@wrongcard' not in b.locator('body').inner_text()
    b.evaluate(
        "()=>[...document.querySelectorAll('.member')]"
        ".find(el=>el.textContent.includes('@nova'))?.scrollIntoView({block:'center'})"
    )
    b.screenshot(path=screens/'partial.png',animations='disabled')
    click('[data-lists=back]')
    assert b.locator('[data-person=mira] .chip').inner_text()=='蓝 V'
    def follow(name,kind='data-backfollow'):
        b.locator('['+kind+'='+name+']').evaluate('el=>el.click()')
    def has_action_target(handle,ident):
        return b.evaluate("""async ([handle,ident])=>{
          const data=await chrome.storage.local.get(
            ['people:alice','partial:alice','relations:alice','mutual:alice']);
          const matches=row=>row?.handle===handle||row?.id===ident;
          const people=Array.isArray(data['people:alice'])&&
            data['people:alice'].some(row=>matches(row)&&row.mutual===true);
          const snapshots=[data['partial:alice'],data['relations:alice']].flatMap(item=>
            Array.isArray(item)?item:[]);
          const followed=snapshots.some(snapshot=>
            [...(snapshot?.following||[])].some(matches)||
            [...(snapshot?.followers||[])].some(row=>matches(row)&&row.mutual===true));
          return people||followed||
            (data['mutual:alice']?.ids||[]).includes(ident);
        }""",[handle,str(ident)])
    def begin_action(target,ident):
        b.evaluate("""([target,ident])=>{
          window.__actionResult=chrome.runtime.sendMessage({
            type:'followBack',account:'alice',target,id:ident
          });
        }""",[target,str(ident)])
    expect(b.locator('[data-backfollow=mira]')).to_be_visible()
    assert b.locator('[data-follow]').count()==0
    assert not b.evaluate("chrome.runtime.sendMessage({type:'followBack',account:'bob',target:'mira'})")
    b.evaluate("chrome.storage.session.remove('follow:bob')")
    b.evaluate("chrome.storage.session.set({'follow:alice':{target:'mira',busy:true,at:Date.now()}})")
    expect(b.locator('[data-backfollow=mira]')).to_be_disabled()
    b.evaluate("chrome.storage.session.remove('follow:alice')")
    expect(b.locator('[data-backfollow=mira]')).to_be_enabled()

    # Follow-back runs through X's JSON API in the signed-in tab. It must not
    # open a page, change history/focus/selection, or write before X confirms.
    x.bring_to_front()
    action_tabs=set(sw.evaluate("async()=>(await chrome.tabs.query({})).map(t=>t.id)"))
    action_pages=set(c.pages)
    x.evaluate("""()=>{
      const t=document.createElement('textarea');
      document.body.append(t);t.value='正在写文案';t.focus();t.setSelectionRange(2,2);
      window.__actionLostFocus=false;t.onblur=()=>window.__actionLostFocus=true;
      window.__actionBefore=[location.href,history.length,scrollY];
    }""")
    api_calls.clear()
    follow('mira')
    expect(b.locator('[data-person=mira] .relation')).to_have_text('互相关注',timeout=20000)
    assert not b.locator('[data-backfollow=mira]').count()
    assert set(c.pages)==action_pages
    assert set(sw.evaluate("async()=>(await chrome.tabs.query({})).map(t=>t.id)"))==action_tabs
    assert x.evaluate("""()=>{
      const t=document.querySelector('textarea');
      return !window.__actionLostFocus && document.activeElement===t &&
        t.value==='正在写文案' && t.selectionStart===2 && !document.querySelector('iframe') &&
        JSON.stringify(window.__actionBefore)===JSON.stringify([location.href,history.length,scrollY]);
    }""")
    x.evaluate("document.querySelector('textarea').remove()")
    assert api_calls.count(('create','1',''))==1,api_calls
    assert ('profile','mira','') in api_calls,api_calls
    assert not any(kind=='destroy' for kind,_,_ in api_calls),api_calls
    assert b.evaluate("""async()=>{
      const data=await chrome.storage.local.get(['people:alice','partial:alice','mutual:alice']);
      return data['partial:alice'][0].following.some(p=>p.handle==='mira'&&p.mutual===true) &&
        data['people:alice'].some(p=>p.handle==='mira'&&p.mutual===true) &&
        data['mutual:alice'].ids.includes('1');
    }""")

    # A 2xx response is not enough: if X does not confirm the new state, no
    # local relationship is written.
    api_calls.clear()
    follow('jo')
    expect(b.locator('[role=status]')).to_contain_text('未确认',timeout=20000)
    assert b.locator('[data-backfollow=jo]').count()==1
    assert api_calls.count(('create','2',''))==1,api_calls
    assert not has_action_target('jo','2')
    b.reload()
    expect(b.locator('[role=status]')).to_contain_text('未确认')
    b.screenshot(path=screens/'06-follow.png',animations='disabled')

    api_calls.clear()
    assert b.evaluate(
        "chrome.runtime.sendMessage({type:'followBack',account:'alice',target:'rollback',id:'99'})"
    ) is False
    assert api_calls.count(('create','99',''))==1,api_calls
    assert not has_action_target('rollback','99')

    # A normal follow updates the following list but never fabricates a
    # historical mutual baseline.
    x.bring_to_front()
    api_calls.clear()
    assert b.evaluate("chrome.runtime.sendMessage({type:'follow',account:'alice',target:'followonly',id:'55'})") is True
    assert b.evaluate("""async()=>{
      const data=await chrome.storage.local.get(['people:alice','partial:alice','mutual:alice']);
      return data['people:alice'].some(p=>p.handle==='followonly'&&p.id==='55'&&p.mutual===false) &&
        data['partial:alice'][0].following.some(p=>p.handle==='followonly'&&p.mutual===false) &&
        !(data['mutual:alice']?.ids||[]).includes('55');
    }""")
    assert api_calls.count(('create','55',''))==1,api_calls
    assert set(c.pages)==action_pages
    assert set(sw.evaluate("async()=>(await chrome.tabs.query({})).map(t=>t.id)"))==action_tabs

    # A changed X csrf cookie must invalidate the captured reader session
    # before another action is sent, even if no X request noticed it yet.
    x.evaluate("""()=>{
      document.cookie='ct0=credchanged; path=/';
    }""")
    api_calls.clear()
    assert b.evaluate(
        "chrome.runtime.sendMessage({type:'follow',account:'alice',target:'nova',id:'3'})"
    ) is False
    assert not any(kind in ('profile','create','destroy') for kind,_,_ in api_calls),api_calls

    # Abnormal accounts expose a silent unfollow action. X destroy must be
    # confirmed before complete/partial snapshots and counts are updated.
    switch('actionuser')
    scan()
    expect(b.locator('#scanLists')).to_be_enabled(timeout=18000)
    click('[data-lists=open]')
    click('[data-group=abnormal]')
    expect(b.locator('[data-person=bad]')).to_be_visible()
    expect(b.locator('[data-unfollow=bad]')).to_be_visible()
    assert b.evaluate("""async()=>{
      const data=await chrome.storage.local.get('relations:actionuser');
      return data['relations:actionuser'][0].following.some(p=>p.handle==='bad') &&
        data['relations:actionuser'][0].reportedFollowing===1;
    }""")
    def bad_still_following():
        return b.evaluate("""async()=>{
          const data=await chrome.storage.local.get('relations:actionuser');
          const current=data['relations:actionuser'][0];
          return current.following.some(p=>p.handle==='bad') &&
            current.reportedFollowing===1;
        }""")
    # Failed or unconfirmed destroy requests never update complete/partial
    # snapshots. A dropped POST must not be retried.
    action_modes['bad']='no-confirm'
    api_calls.clear()
    b.locator('[data-unfollow=bad]').evaluate('el=>el.click()')
    expect(b.locator('[role=status]')).to_contain_text('未确认取关',timeout=15000)
    assert api_calls.count(('destroy','80',''))==1,api_calls
    assert bad_still_following()

    action_modes['bad']='http-500'
    api_calls.clear()
    assert b.evaluate(
        "chrome.runtime.sendMessage({type:'unfollow',account:'actionuser',target:'bad',id:'80'})"
    ) is False
    assert api_calls.count(('destroy','80',''))==1,api_calls
    assert bad_still_following()

    action_modes['bad']='drop'
    api_calls.clear()
    assert b.evaluate(
        "chrome.runtime.sendMessage({type:'unfollow',account:'actionuser',target:'bad',id:'80'})"
    ) is False
    assert api_calls.count(('destroy','80',''))==1,api_calls
    assert bad_still_following()
    action_modes['bad']='ok'

    x.bring_to_front()
    unfollow_tabs=set(sw.evaluate("async()=>(await chrome.tabs.query({})).map(t=>t.id)"))
    unfollow_pages=set(c.pages)
    x.evaluate("""()=>{
      window.__unfollowBefore=[location.href,history.length,scrollY];
    }""")
    api_calls.clear()
    b.locator('[data-unfollow=bad]').evaluate('el=>el.click()')
    expect(b.locator('[role=status]')).to_contain_text('已取关 @bad',timeout=20000)
    expect(b.locator('[data-person=bad]')).to_have_count(0)
    assert set(c.pages)==unfollow_pages
    assert set(sw.evaluate("async()=>(await chrome.tabs.query({})).map(t=>t.id)"))==unfollow_tabs
    assert x.evaluate("()=>JSON.stringify(__unfollowBefore)===JSON.stringify([location.href,history.length,scrollY])")
    assert api_calls.count(('destroy','80',''))==1,api_calls
    assert not any(kind=='create' for kind,_,_ in api_calls),api_calls
    assert b.evaluate("""async()=>{
      const data=await chrome.storage.local.get(
        ['relations:actionuser','people:actionuser','mutual:actionuser']);
      const current=data['relations:actionuser'][0];
      return !current.following.some(p=>p.handle==='bad') && current.reportedFollowing===0 &&
        (data['people:actionuser']||[]).filter(p=>p.handle==='bad')
          .every(p=>p.mutual===false) &&
        !(data['mutual:actionuser']?.ids||[]).includes('80');
    }""")

    # Pause, active-tab change, account switch, and credential rotation must
    # cancel a pending operation without persisting a stale result.
    switch('alice')
    x.bring_to_front()
    pause_action=action_event('pauseback')
    begin_action('pauseback','70')
    assert pause_action['started'].wait(8),api_calls
    b.locator('#pause').evaluate('el=>el.click()')
    b.wait_for_function("async()=>(await chrome.storage.local.get('paused')).paused===true")
    pause_action['release'].set()
    assert b.evaluate("()=>window.__actionResult") is False
    assert not has_action_target('pauseback','70')
    b.locator('#pause').evaluate('el=>el.click()')
    b.wait_for_function("async()=>(await chrome.storage.local.get('paused')).paused!==true")

    x.bring_to_front()
    tab_action=action_event('tabback')
    begin_action('tabback','71')
    assert tab_action['started'].wait(8),api_calls
    b.bring_to_front()
    b.wait_for_timeout(150)
    x.bring_to_front()
    b.wait_for_timeout(150)
    tab_action['release'].set()
    assert b.evaluate("()=>window.__actionResult") is False
    assert not has_action_target('tabback','71')

    # Losing browser-window focus during an action also latches cancellation,
    # even if the X tab is focused again before X finishes confirming.
    x.bring_to_front()
    win_action=action_event('winback')
    begin_action('winback','74')
    assert win_action['started'].wait(8),api_calls
    x_window=b.evaluate("async()=>{const [t]=await chrome.tabs.query({active:true,currentWindow:true});return t.windowId}")
    other_window=sw.evaluate("async()=>{const w=await chrome.windows.create({url:'about:blank',focused:true});return w.id}")
    b.wait_for_timeout(150)
    sw.evaluate("async id=>await chrome.windows.update(id,{focused:true})",x_window)
    b.wait_for_timeout(150)
    win_action['release'].set()
    assert b.evaluate("()=>window.__actionResult") is False
    assert not has_action_target('winback','74')
    sw.evaluate("async id=>await chrome.windows.remove(id)",other_window)
    x.bring_to_front()

    switch_action=action_event('switchback')
    begin_action('switchback','72')
    assert switch_action['started'].wait(8),api_calls
    switch('bob',quiet=False)
    switch_action['release'].set()
    assert b.evaluate("()=>window.__actionResult") is False
    assert not has_action_target('switchback','72')

    switch('alice')
    x.bring_to_front()
    credential_action=action_event('credback')
    begin_action('credback','73')
    assert credential_action['started'].wait(8),api_calls
    x.evaluate("""async()=>{
      document.cookie='ct0=credchanged; path=/';
      await fetch('/i/api/1.1/account/settings.json?fixture_account=alice',{
        headers:{Authorization:'Bearer credchanged','X-Csrf-Token':'credchanged'}
      }).catch(()=>{});
    }""")
    x.wait_for_timeout(300)
    credential_action['release'].set()
    assert b.evaluate("()=>window.__actionResult") is False
    assert not has_action_target('credback','73')

    switch('bob')
    b.wait_for_timeout(700)
    assert not b.locator('.member').count()
    existing_pages=set(c.pages)
    api_calls.clear()
    switch('listuser')
    def capture(name,reveal=None):
        b.wait_for_timeout(400)
        if reveal:
            target=b.locator(reveal).first
            expect(target).to_be_visible()
            b.evaluate("selector=>document.querySelector(selector)?.scrollIntoView({block:'center'})",reveal)
            b.wait_for_timeout(100)
        b.screenshot(path=screens/(name+'.png'),animations='disabled')
    capture('relations-link')
    assert not [call for call in api_calls if call[0] in ('followers','following')]
    scan()
    expect(b.locator('#totalFans')).to_have_text('2')
    capture('scanning')
    expect(b.locator('[data-person=friend]')).to_be_visible(timeout=16000)
    expect(b.locator('#totalFans')).to_have_text('2')
    capture('scanned')
    click('[data-lists=open]')
    expect(b.locator('.section-head h2')).to_have_text('总览')
    labels=b.locator('.categoryTile').evaluate_all(
        "els=>els.map(e=>({key:e.dataset.category,label:e.querySelector('span').textContent.trim(),value:e.querySelector('b').textContent.trim()}))"
    )
    assert [row['label'] for row in labels]==[
        '总览','取关了我','账号异常','对方未回关','我未回关','真互关','全部关注','全部粉丝','历史'
    ],labels
    assert [row['value'] for row in labels]==['完整','—','0','1','1','1','2','2','1'],labels
    expect(b.locator('[data-group=lost]')).to_be_disabled()
    b.wait_for_timeout(300)
    b.screenshot(path=screens/'categories-overview.png',animations='disabled')
    click('[data-group=mutual]')
    click('[data-note-edit=friend]')
    b.locator('#noteInput').fill('重点合作')
    b.locator('[data-note-form=friend] button[type=submit]').click()
    expect(b.locator('[data-person=friend] .personNote')).to_contain_text('重点合作')
    click('[data-meta-white=friend]')
    expect(b.locator('[data-person=friend] .chip.white')).to_be_visible()
    click('[data-group=outgoing]')
    expect(b.locator('[data-group=outgoing] b')).to_have_text('1')
    click('[data-meta-ignore=other]')
    expect(b.locator('[data-person=other]')).to_have_count(0)
    expect(b.locator('[data-group=outgoing] b')).to_have_text('0')
    expect(b.locator('[data-ignored-toggle]')).to_contain_text('显示已忽略 1')
    click('[data-group=following]')
    expect(b.locator('[data-person=other] .chip.ignored')).to_be_visible()
    b.evaluate("()=>document.querySelector('[data-person=other]')?.scrollIntoView({block:'center'})")
    b.wait_for_timeout(300)
    b.screenshot(path=screens/'meta-actions.png',animations='disabled')
    click('[data-meta-ignore=other]')
    expect(b.locator('[data-person=other] .chip.ignored')).to_have_count(0)
    click('[data-group=outgoing]')
    expect(b.locator('[data-group=outgoing] b')).to_have_text('1')
    click('[data-group=following]')
    click('[data-whitelist-toggle]')
    expect(b.locator('[data-person=friend]')).to_be_visible()
    expect(b.locator('[data-person=other]')).to_have_count(0)
    click('[data-whitelist-toggle]')
    expect(b.locator('[data-person=other]')).to_be_visible()
    b.reload()
    expect(b.locator('#status')).to_contain_text('@listuser',timeout=6000)
    open_people()
    click('[data-lists=open]')
    click('[data-group=mutual]')
    expect(b.locator('[data-person=friend] .chip.white')).to_be_visible()
    expect(b.locator('[data-person=friend] .personNote')).to_contain_text('重点合作')
    assert b.evaluate("chrome.storage.local.get('meta:bob')")=={}
    click('[data-category=overview]')
    click('[data-group=mutual]')
    expect(b.locator('.member')).to_contain_text('@friend')
    click('[data-group=outgoing]')
    expect(b.locator('.member')).to_contain_text('@other')
    click('[data-group=incoming]')
    expect(b.locator('.member')).to_contain_text('@oldfan')
    b.locator('#find').fill('oldfan')
    click('[data-filter=none]')
    click('[data-person=oldfan]')
    expect(b.locator('[data-back]')).to_be_visible()
    open_people()
    assert b.locator('#find').input_value()==''
    assert 'on' in (b.locator('[data-filter=all]').get_attribute('class') or '').split()
    assert not b.locator('[data-back]').count()
    expect(b.locator('[data-person=friend]')).to_be_visible()
    expect(b.locator('[data-person=oldfan]')).to_be_visible()
    click('[data-group=following]')
    assert b.locator('#find').input_value()==''
    assert 'on' in (b.locator('[data-filter=all]').get_attribute('class') or '').split()
    expect(b.locator('[data-person=friend]')).to_be_visible()
    expect(b.locator('[data-person=other]')).to_be_visible()
    click('[data-group=followers]')
    expect(b.locator('[data-person=friend]')).to_be_visible()
    expect(b.locator('[data-person=oldfan]')).to_be_visible()
    click('[data-group=history]')
    expect(b.locator('.historyCard')).to_have_count(1)
    expect(b.locator('.historyCard')).to_contain_text('首次完整扫描')
    expect(b.locator('.historyCard .historyStats div').filter(has_text='取关了我')).to_contain_text('—')
    b.screenshot(path=screens/'categories-history.png',animations='disabled')
    click('[data-category=overview]')
    click('[data-group=mutual]')
    try:
        expect(b.locator('[data-group=mutual]')).to_be_visible(timeout=15500)
    except AssertionError:
        print(b.locator('body').inner_text(),scans,[t.url for t in c.pages])
        raise
    expect(b.locator('#scanLists')).to_be_enabled()
    capture('relations-first','.member')
    scan_round=1
    scan()
    expect(b.locator('[data-group=lost]')).to_be_enabled(timeout=15500)
    click('[data-category=overview]')
    labels=b.locator('.categoryTile').evaluate_all(
        "els=>els.map(e=>({key:e.dataset.category,value:e.querySelector('b').textContent.trim()}))"
    )
    assert {row['key']:row['value'] for row in labels}=={
        'overview':'完整','unfollowed':'0','abnormal':'0','nonFollowback':'1',
        'notFollowedBack':'1','mutual':'1','following':'2','followers':'2','history':'2'
    },labels
    click('[data-group=history]')
    expect(b.locator('.historyCard')).to_have_count(2)
    expect(b.locator('.historyCard').first).to_contain_text('新增粉丝 +1')
    expect(b.locator('.historyCard').first).to_contain_text('减少粉丝 -1')
    b.screenshot(path=screens/'categories-history-two-scans.png',animations='disabled')
    for kind,name in [('incoming','newfan'),('outgoing','other'),('mutual','friend')]:
        click('[data-group='+kind+']')
        expect(b.locator('.member')).to_contain_text('@'+name)
    assert {kind for kind,account,_ in api_calls if account=='listuser' and kind in ('followers','following')}=={'followers','following'}
    saved=b.evaluate("chrome.storage.local.get('relations:listuser')")
    assert len(saved['relations:listuser'])==2
    api_calls.clear()
    scan_round=3
    scan()
    expect(b.locator('#scanLists')).to_be_enabled(timeout=15000)
    assert {'graphql-followers','graphql-following'} <= {kind for kind,_,_ in api_calls}
    saved=b.evaluate("chrome.storage.local.get('relations:listuser')")
    assert len(saved['relations:listuser'])==2
    assert len(saved['relations:listuser'][0]['followers'])==2
    scan_round=4
    scan()
    expect(b.locator('.scanStatus')).to_contain_text('名单不完整',timeout=12000)
    assert saved==b.evaluate("chrome.storage.local.get('relations:listuser')")
    scan_round=2
    scan()
    expect(b.locator('.scanStatus')).to_contain_text('读取粉丝')
    expect(b.locator('.scanStatus')).to_contain_text('名单不完整',timeout=19000)
    capture('relations-incomplete','.member')
    assert saved==b.evaluate("chrome.storage.local.get('relations:listuser')")
    scan()
    expect(b.locator('.scanStatus')).to_contain_text('读取粉丝')
    click('#pause')
    expect(b.locator('#scanLists')).to_be_disabled()
    b.wait_for_function("async()=>(await chrome.storage.local.get('paused')).paused===true")
    list_kinds={'followers','following','graphql-followers','graphql-following'}
    paused_calls=[row for row in api_calls if row[0] in list_kinds and row[1]=='listuser']
    b.wait_for_timeout(2600)
    assert [row for row in api_calls
            if row[0] in list_kinds and row[1]=='listuser']==paused_calls, api_calls
    assert set(c.pages)==existing_pages,[t.url for t in c.pages]
    assert not x.locator('iframe').count()
    assert saved==b.evaluate("chrome.storage.local.get('relations:listuser')")
    switch('bob',quiet=False)
    click('[data-lists=open]')
    expect(b.locator('body')).to_contain_text('尚无完整名单')
    assert not b.locator('.member').count()
    click('#pause')
    switch('listuser')
    click('[data-lists=open]')
    scan()
    expect(b.locator('.scanStatus')).to_contain_text('读取粉丝')
    switch('bob',quiet=False)
    b.wait_for_timeout(1400)
    assert set(c.pages)==existing_pages,[t.url for t in c.pages]
    assert not x.locator('iframe').count()
    assert saved==b.evaluate("chrome.storage.local.get('relations:listuser')")
    assert not b.evaluate("chrome.storage.local.get('relations:bob')")
    switch('listuser')
    click('[data-lists=open]')
    scan_round=2
    scan()
    expect(b.locator('.scanStatus')).to_contain_text('读取粉丝')
    stale_stop=sw.evaluate("""async()=>{
      const replies=[];
      for(const tab of await chrome.tabs.query({})) {
        try { replies.push(await chrome.tabs.sendMessage(tab.id,{type:'xStopScan'})); }
        catch {}
      }
      return replies;
    }""")
    assert False in stale_stop,stale_stop
    expect(b.locator('.scanStatus')).to_contain_text('名单不完整',timeout=12000)
    expect(b.locator('#scanLists')).to_be_enabled(timeout=4000)
    assert saved==b.evaluate("chrome.storage.local.get('relations:listuser')")
    api_calls.clear()
    scan_round=5
    scan()
    deadline=monotonic()+12
    while not any(kind=='graphql-following' and account=='listuser'
                  for kind,account,_ in api_calls):
        if monotonic()>deadline: raise AssertionError(('round5-start',api_calls))
        sleep(0.05)
    deadline=monotonic()+12
    while True:
        state=b.evaluate(
            "async()=>await chrome.runtime.sendMessage({type:'scanStatus',account:'listuser'})"
        )
        if state and state.get('busy') is False: break
        if monotonic()>deadline: raise AssertionError(('round5-busy',state,api_calls))
        sleep(0.05)
    expect(b.locator('#scanLists')).to_be_enabled(timeout=4000)
    expect(b.locator('.scanStatus')).to_contain_text('名单不完整',timeout=12000)
    assert saved==b.evaluate("chrome.storage.local.get('relations:listuser')")
    scan_round=6
    scan()
    deadline=monotonic()+12
    while not any(kind=='graphql-following' and account=='listuser'
                  for kind,account,_ in api_calls):
        if monotonic()>deadline: raise AssertionError(('round6-start',api_calls))
        sleep(0.05)
    deadline=monotonic()+18
    while True:
        state=b.evaluate("""async()=>{
            const status=await chrome.runtime.sendMessage({type:'scanStatus',account:'listuser'});
            const data=await chrome.storage.local.get('relations:listuser');
            return {busy:status?.busy,rows:data['relations:listuser']||[]};
        }""")
        rows=state.get('rows') or []
        if (state.get('busy') is False and rows and
                rows[0].get('followers')==[] and len(rows[0].get('following',[]))==2):
            break
        if monotonic()>deadline: raise AssertionError(('round6-state',state,api_calls))
        sleep(0.05)
    exact_lists=state['rows']
    assert exact_lists[0]['followers']==[]
    assert len(exact_lists)>=2,exact_lists
    assert len(exact_lists[1]['followers'])-len(exact_lists[0]['followers'])==2,exact_lists
    expect(b.locator('#scanLists')).to_be_enabled(timeout=12000)
    assert b.evaluate("chrome.storage.local.get('relations:listuser')")['relations:listuser'][0]['followers']==[]

    # A real unfollow keeps the previous mutual in the following list while
    # removing them from followers. Only that exact case belongs in "unfollowed me".
    unfollow_round=0
    api_calls.clear()
    switch('unfollowuser')
    scan()
    expect(b.locator('#scanLists')).to_be_enabled(timeout=18000)
    click('[data-lists=open]')
    expect(b.locator('[data-group=lost]')).to_be_disabled()
    expect(b.locator('[data-group=mutual] b')).to_have_text('2')
    expect(b.locator('[data-group=followers] b')).to_have_text('2')
    expect(b.locator('[data-group=following] b')).to_have_text('2')
    unfollow_round=1
    scan()
    expect(b.locator('#scanLists')).to_be_enabled(timeout=18000)
    expect(b.locator('[data-group=lost]')).to_be_enabled()
    expect(b.locator('[data-group=lost] b')).to_have_text('1')
    click('[data-group=lost]')
    expect(b.locator('.member')).to_contain_text('@leave')
    assert not b.locator('.member').filter(has_text='@stay').count()
    capture('relations-lost','.member')
    click('[data-category=overview]')
    expect(b.locator('.overviewStats article').filter(has_text='取关了我')).to_contain_text('1')
    saved_unfollow=b.evaluate(
        "chrome.storage.local.get(['relations:unfollowuser','history:unfollowuser','mutual:unfollowuser'])"
    )
    assert len(saved_unfollow['relations:unfollowuser'])==2
    assert [p['handle'] for p in saved_unfollow['relations:unfollowuser'][0]['followers']]==['stay']
    assert [p['handle'] for p in saved_unfollow['relations:unfollowuser'][0]['following']]==['stay','leave']
    assert saved_unfollow['history:unfollowuser'][0]['unfollowedMe']==1
    assert '82' in saved_unfollow['mutual:unfollowuser']['ids']
    # A later scan with the same relationship must keep remembering the
    # historical mutual instead of dropping "unfollowed me" back to zero.
    scan()
    expect(b.locator('#scanLists')).to_be_enabled(timeout=18000)
    expect(b.locator('[data-group=lost] b')).to_have_text('1')
    click('[data-group=lost]')
    expect(b.locator('.member')).to_contain_text('@leave')
    repeated_unfollow=b.evaluate(
        "chrome.storage.local.get(['history:unfollowuser','mutual:unfollowuser'])"
    )
    assert repeated_unfollow['history:unfollowuser'][0]['unfollowedMe']==1
    assert '82' in repeated_unfollow['mutual:unfollowuser']['ids']
    expect(b.locator('[data-unfollow=leave]')).to_be_visible()
    relationship_state[('unfollowuser','leave')]={'following':True,'followed_by':False}
    unfollow_pages=set(c.pages)
    unfollow_tabs=set(sw.evaluate("async()=>(await chrome.tabs.query({})).map(t=>t.id)"))
    x.evaluate("""()=>{
      window.__lostBefore=[location.href,history.length,scrollY];
    }""")
    api_calls.clear()
    b.locator('[data-unfollow=leave]').evaluate('el=>el.click()')
    expect(b.locator('[role=status]')).to_contain_text('已取关 @leave',timeout=20000)
    expect(b.locator('[data-person=leave]')).to_have_count(0)
    assert api_calls.count(('destroy','82',''))==1,api_calls
    assert not [call for call in api_calls if call[0]=='create'],api_calls
    assert set(c.pages)==unfollow_pages
    assert set(sw.evaluate("async()=>(await chrome.tabs.query({})).map(t=>t.id)"))==unfollow_tabs
    assert x.evaluate("()=>JSON.stringify(__lostBefore)===JSON.stringify([location.href,history.length,scrollY])")
    after_lost_unfollow=b.evaluate(
        "chrome.storage.local.get(['relations:unfollowuser','people:unfollowuser','mutual:unfollowuser'])"
    )
    current_relation=after_lost_unfollow['relations:unfollowuser'][0]
    assert [p['handle'] for p in current_relation['following']]==['stay']
    assert current_relation['reportedFollowing']==1
    assert all(p.get('mutual') is False for p in after_lost_unfollow['people:unfollowuser']
               if p['handle']=='leave')
    assert '82' in after_lost_unfollow['mutual:unfollowuser']['ids']
    capture('relations-lost-unfollowed')

    # Six local analysis views render from the stored scans and observed posts.
    click('[data-tab=analysis]')
    expect(b.locator('.section-head h2')).to_have_text('分析')
    analysis_buttons=b.locator('[data-analysis]').evaluate_all(
        "els=>els.map(e=>({key:e.dataset.analysis,label:e.textContent.trim()}))"
    )
    assert analysis_buttons==[
        {'key':'circle','label':'互动圈'},
        {'key':'tree','label':'关系树'},
        {'key':'valuation','label':'账号估值'},
        {'key':'fun','label':'趣味'},
        {'key':'changes','label':'变化'},
        {'key':'timeline','label':'长时间线'},
    ],analysis_buttons
    analysis_checks=[
        ('circle','circleStage','analysis-circle.png'),
        ('tree','treeGrid','analysis-tree.png'),
        ('valuation','valuationHero','analysis-valuation.png'),
        ('fun','funGrid','analysis-fun.png'),
        ('changes','chartCard','analysis-changes.png'),
        ('timeline','timelineList','analysis-timeline.png'),
    ]
    for key,selector,filename in analysis_checks:
        click('[data-analysis='+key+']')
        expect(b.locator('[data-analysis='+key+']')).to_have_attribute('aria-pressed','true')
        expect(b.locator('.analysisBody .'+selector)).to_be_visible()
        assert b.evaluate("()=>document.querySelector('#panel').scrollWidth<=document.querySelector('#panel').clientWidth+1")
        b.screenshot(path=screens/filename,animations='disabled')
    click('[data-analysis=circle]')
    expect(b.locator('.circleRanking .circleRow')).to_have_count(2)
    assert b.locator('.circleRow').evaluate_all(
        "els=>els.map(e=>e.querySelector('.circleTotal b').textContent.trim())"
    )==['3','2']
    assert '收到 2' in b.locator('.circleRow').first.inner_text()
    assert '发出 1' in b.locator('.circleRow').first.inner_text()
    geometry=b.locator('.circleNode').evaluate_all("""els=>els.map(el=>{
      const r=el.getBoundingClientRect();
      return {x:r.x,y:r.y,w:r.width,h:r.height};
    })""")
    assert 1<=len(geometry)<=8
    for i,left in enumerate(geometry):
        for right in geometry[i+1:]:
            overlap=(left['x'] < right['x']+right['w'] and
                     right['x'] < left['x']+left['w'] and
                     left['y'] < right['y']+right['h'] and
                     right['y'] < left['y']+left['h'])
            assert not overlap,(left,right)
    assert b.locator('[data-circle-export=png]').is_visible()
    assert b.locator('[data-circle-export=csv]').is_visible()
    with b.expect_download() as csv_download:
        b.locator('[data-circle-export=csv]').click()
    csv_path=csv_download.value.path()
    csv_text=Path(csv_path).read_text(encoding='utf-8-sig')
    assert csv_text.splitlines()[0]=='排名,账号,昵称,互动次数,收到,发出,回复,引用,提及,转推,最近互动,关系'
    assert csv_text.splitlines()[1].startswith('1,@bob,')
    with b.expect_download() as png_download:
        b.locator('[data-circle-export=png]').click()
    assert Path(png_download.value.path()).read_bytes()[:8]==b'\x89PNG\r\n\x1a\n'

    # Feedsieve caches use parsed field names. Reloading must accept both live
    # responses and stored cache data, then render posts, creators and sorts.
    cache_now=b.evaluate('Date.now()')
    hot_cache={
        'cachedAt':cache_now,
        'data':{
            'generatedAt':cache_now-60000,
            'windowHours':1,
            'minReporters':2,
            'posts':[
                {
                    'postId':'1001','handle':'alpha','displayName':'Alpha','verified':True,
                    'createdAt':cache_now-300000,'views':12000,'likes':210,'retweets':18,
                    'replies':9,'velocity':820,'breakout':2.4,'heat':97,'rank':1,
                },
                {
                    'postId':'1002','handle':'beta','displayName':'Beta','verified':False,
                    'createdAt':cache_now-600000,'views':9000,'likes':80,'retweets':6,
                    'replies':3,'velocity':410,'breakout':1.3,'heat':75,'rank':2,
                },
                {
                    'postId':'1004','handle':'delta','displayName':'Delta','verified':False,
                    'createdAt':cache_now-900000,'views':4000,'likes':40,'retweets':4,
                    'replies':2,'velocity':120,'breakout':None,'heat':60,'rank':3,
                },
            ],
            'day':[
                {
                    'postId':'1003','handle':'gamma','displayName':'Gamma','verified':False,
                    'createdAt':cache_now-3600000,'views':25000,'likes':500,'retweets':30,
                    'replies':20,'velocity':300,'breakout':1.8,'heat':88,'rank':1,
                },
            ],
        },
    }
    creator_cache={
        'cachedAt':cache_now,
        'data':{
            'generatedAt':cache_now-60000,
            'windowDays':30,
            'minSample':10,
            'creators':[
                {
                    'handle':'alpha','displayName':'Alpha','verified':True,'followers':12000,
                    'sample':30,'medianViews':5000,'medianLikes':180,'outlierRate':0.25,
                    'breakout':3.8,'saveRate':0.02,'lastPostAt':cache_now-120000,
                },
                {
                    'handle':'beta','displayName':'Beta','verified':False,'followers':22000,
                    'sample':24,'medianViews':9000,'medianLikes':300,'outlierRate':0.45,
                    'breakout':1.9,'saveRate':0.03,'lastPostAt':cache_now-300000,
                },
                {
                    'handle':'gamma','displayName':'{{nickname}}','verified':False,'followers':8000,
                    'sample':18,'medianViews':3000,'medianLikes':90,'outlierRate':0.1,
                    'breakout':2.2,'saveRate':0.07,'lastPostAt':cache_now-600000,
                },
            ],
        },
    }
    b.evaluate("""caches=>chrome.storage.local.set({
      'feedsieve:hot':caches.hot,'feedsieve:creators':caches.creators
    })""",{'hot':hot_cache,'creators':creator_cache})
    b.reload()
    expect(b.locator('#status')).to_contain_text('@unfollowuser',timeout=7000)
    click('[data-tab=rank]')
    click('[data-board-source=hot]')
    expect(b.locator('.section-head h2')).to_have_text('X 全站热帖')
    expect(b.locator('.feedCard')).to_have_count(3)
    expect(b.locator('.feedSummary')).to_contain_text('正在升温')
    expect(b.locator('.feedCard').first).to_contain_text('@alpha')
    expect(b.locator('.feedCard').filter(has_text='@delta')).to_be_visible()
    b.screenshot(path=screens/'feedsieve-hot.png',animations='disabled')
    click('[data-global-board=day]')
    expect(b.locator('.feedCard')).to_have_count(1)
    expect(b.locator('.feedCard')).to_contain_text('@gamma')
    click('[data-board-source=creators]')
    expect(b.locator('.section-head h2')).to_have_text('最热博主')
    expect(b.locator('.creatorCard')).to_have_count(3)
    expect(b.locator('.creatorCard').first).to_contain_text('@beta')
    expect(b.locator('.creatorCard').filter(has_text='@gamma')).to_contain_text('@gamma')
    click('[data-creator-sort=breakout]')
    expect(b.locator('.creatorCard').first).to_contain_text('@alpha')
    click('[data-creator-sort=save]')
    expect(b.locator('.creatorCard').first).to_contain_text('@gamma')
    b.screenshot(path=screens/'feedsieve-creators.png',animations='disabled')
    open_people()

    # First scan after upgrading from 0.1.14: old people rows only had mutual
    # flags and handles, so matched ids must migrate into the persistent baseline.
    switch('legacyuser')
    b.wait_for_timeout(200)
    b.evaluate("""async()=>{
      const now=Date.now();
      await chrome.storage.local.set({'people:legacyuser':[
        {id:'1',handle:'gabriel',name:'Gabriel',badge:'blue',mutual:true,discovered:now-3600000,followed:null,read:true},
        {id:'3',handle:'tunk',name:'Tunk',badge:'none',mutual:true,discovered:now-3600000,followed:null,read:true}
      ]});
      return true;
    }""")
    scan()
    expect(b.locator('#scanLists')).to_be_enabled(timeout=18000)
    click('[data-lists=open]')
    expect(b.locator('[data-group=lost]')).to_be_enabled()
    expect(b.locator('[data-group=lost] b')).to_have_text('2')
    click('[data-group=lost]')
    expect(b.locator('.member')).to_have_count(2)
    expect(b.locator('[data-person=gabriel]')).to_be_visible()
    expect(b.locator('[data-person=tunk]')).to_be_visible()
    legacy_saved=b.evaluate(
        "chrome.storage.local.get(['history:legacyuser','mutual:legacyuser'])"
    )
    assert {'1','3'} <= set(legacy_saved['mutual:legacyuser']['ids'])
    assert legacy_saved['history:legacyuser'][0]['unfollowedMe']==2

    # Empty terminal pages and empty GraphQL fallbacks must keep prior history.
    empty_modes['empty_rest']=False
    api_calls.clear()
    switch('empty_rest')
    scan()
    expect(b.locator('#scanLists')).to_be_enabled(timeout=18000)
    saved_rest=b.evaluate("chrome.storage.local.get('relations:empty_rest')")
    assert len(saved_rest['relations:empty_rest'][0]['followers'])==3
    assert len(saved_rest['relations:empty_rest'][0]['following'])==1
    api_calls.clear()
    b.wait_for_timeout(1200)
    assert not api_calls,api_calls
    empty_modes['empty_rest']=True
    scan()
    expect(b.locator('.scanStatus')).to_contain_text('名单不完整',timeout=18000)
    expect(b.locator('.scanStatus')).to_contain_text('未更新关注变化')
    assert saved_rest==b.evaluate("chrome.storage.local.get('relations:empty_rest')")
    partial_rest=b.evaluate("chrome.storage.local.get('partial:empty_rest')")
    assert partial_rest['partial:empty_rest'][0]['followers']==[]
    assert len(partial_rest['partial:empty_rest'][0]['following'])==1
    click('[data-group=mutual]')
    expect(b.locator('.notice').filter(has_text='保留上次完整名单')).to_be_visible()
    click('[data-group=abnormal]')
    expect(b.locator('.notice').filter(has_text='保留上次完整名单')).to_be_visible()
    assert ('graphql-followers','empty_rest','') in api_calls,api_calls
    empty_modes['empty_graph']=False
    api_calls.clear()
    switch('empty_graph')
    scan()
    expect(b.locator('#scanLists')).to_be_enabled(timeout=18000)
    saved_graph=b.evaluate("chrome.storage.local.get('relations:empty_graph')")
    assert len(saved_graph['relations:empty_graph'][0]['followers'])==5
    assert len(saved_graph['relations:empty_graph'][0]['following'])==1
    api_calls.clear()
    b.wait_for_timeout(1200)
    assert not api_calls,api_calls
    empty_modes['empty_graph']=True
    scan()
    expect(b.locator('.scanStatus')).to_contain_text('名单不完整',timeout=18000)
    expect(b.locator('.scanStatus')).to_contain_text('empty-terminal')
    expect(b.locator('.scanStatus')).to_contain_text('未更新关注变化')
    assert saved_graph==b.evaluate("chrome.storage.local.get('relations:empty_graph')")
    partial_graph=b.evaluate("chrome.storage.local.get('partial:empty_graph')")
    assert [p['handle'] for p in partial_graph['partial:empty_graph'][0]['followers']]==['partial1','partial2']
    assert {('followers','empty_graph','-1'),('followers','empty_graph','next'),
            ('graphql-followers','empty_graph','')} <= set(api_calls),api_calls

    # Reaching the profile total on a cursor-bottom=0 page with no items is a
    # real terminal page and must replace the current relations snapshot.
    exact_modes['graph_exact']=False
    api_calls.clear()
    switch('graph_exact')
    scan()
    expect(b.locator('#scanLists')).to_be_enabled(timeout=18000)
    saved_exact=b.evaluate("chrome.storage.local.get('relations:graph_exact')")
    assert [p['handle'] for p in saved_exact['relations:graph_exact'][0]['followers']]==[
        'exactold1','exactold2'
    ]
    assert [p['handle'] for p in saved_exact['relations:graph_exact'][0]['following']]==['exactfollow']
    exact_modes['graph_exact']=True
    api_calls.clear()
    scan()
    expect(b.locator('#scanLists')).to_be_enabled(timeout=18000)
    exact_after=b.evaluate("chrome.storage.local.get('relations:graph_exact')")
    assert [p['handle'] for p in exact_after['relations:graph_exact'][0]['followers']]==[
        'exactnew1','exactnew2'
    ]
    assert [p['handle'] for p in exact_after['relations:graph_exact'][0]['following']]==['exactfollow']
    assert [p['handle'] for p in exact_after['relations:graph_exact'][1]['followers']]==[
        'exactold1','exactold2'
    ]
    assert b.evaluate("chrome.storage.local.get('partial:graph_exact')")=={'partial:graph_exact':[]}
    assert {('followers','graph_exact','-1'),('graphql-followers','graph_exact',''),
            ('graphql-followers','graph_exact','next')} <= set(api_calls),api_calls

    # Non-empty pages without a next cursor must not replace complete history.
    cursor_modes['rest_missing']=False
    cursor_modes['graph_missing']=False
    api_calls.clear()
    switch('cursor_gap')
    scan()
    expect(b.locator('#scanLists')).to_be_enabled(timeout=18000)
    saved_cursor=b.evaluate("chrome.storage.local.get('relations:cursor_gap')")
    assert sorted(p['handle'] for p in saved_cursor['relations:cursor_gap'][0]['followers'])==['gap1','gap2']
    assert [p['handle'] for p in saved_cursor['relations:cursor_gap'][0]['following']]==['gap2']
    api_calls.clear()
    cursor_modes['rest_missing']=True
    cursor_modes['graph_missing']=True
    scan()
    expect(b.locator('#scanLists')).to_be_enabled(timeout=18000)
    expect(b.locator('.scanStatus')).to_contain_text('名单不完整')
    expect(b.locator('.scanStatus')).to_contain_text('missing-cursor')
    expect(b.locator('.scanStatus')).to_contain_text('未更新关注变化')
    assert saved_cursor==b.evaluate("chrome.storage.local.get('relations:cursor_gap')")
    partial_cursor=b.evaluate("chrome.storage.local.get('partial:cursor_gap')")
    assert sorted(p['handle'] for p in partial_cursor['partial:cursor_gap'][0]['followers'])==[
        'graphpartial','restpartial'
    ]
    assert [p['handle'] for p in partial_cursor['partial:cursor_gap'][0]['following']]==['gap2']
    assert {('followers','cursor_gap','-1'),('graphql-followers','cursor_gap','')} <= set(api_calls),api_calls

    # A same-document account switch aborts the old scan before it can continue
    # with new session headers or persist partial data.
    switch('lifecyclea',quiet=False)
    lifecycle_calls.clear(); api_calls.clear(); switch_started.clear(); switch_release.clear()
    scan()
    assert switch_started.wait(5),(api_calls,lifecycle_calls)
    x.evaluate("""async()=>{
        const profile=document.querySelector('[data-testid="AppTabBar_Profile_Link"]');
        profile.setAttribute('href','/lifecycleb');
        document.body.append(document.createElement('span'));
        document.cookie='ct0=bswitch; path=/';
        await fetch('/i/api/1.1/account/settings.json?fixture_account=lifecycleb',{
            headers:{Authorization:'Bearer bswitch','X-Csrf-Token':'bswitch'}
        }).catch(()=>{});
    }""")
    lifecycle_keys=[
        'relations:lifecyclea','partial:lifecyclea','people:lifecyclea','total:lifecyclea',
        'relations:lifecycleb','partial:lifecycleb','people:lifecycleb','total:lifecycleb'
    ]
    try:
        expect(b.locator('#status')).to_contain_text('@lifecycleb',timeout=6000)
        expect(b.locator('#scanLists')).to_be_enabled(timeout=4000)
        lifecycle_storage=b.evaluate("keys=>chrome.storage.local.get(keys)",lifecycle_keys)
        assert lifecycle_storage=={},lifecycle_storage
    finally:
        switch_release.set()
    b.wait_for_timeout(700)
    lifecycle_storage=b.evaluate("keys=>chrome.storage.local.get(keys)",lifecycle_keys)
    assert lifecycle_storage=={},lifecycle_storage
    scan_headers=[entry for entry in lifecycle_calls
        if '/UserByScreenName' in entry[0] or '/followers/list.json' in entry[0]
        or '/friends/' in entry[0] or entry[0].endswith('/Followers') or entry[0].endswith('/Following')]
    assert scan_headers and all(auth=='Bearer fixture' and csrf=='fixture'
        for _,auth,csrf in scan_headers),scan_headers

    # A page identity that disagrees with the captured login session must not
    # issue profile/list requests or write into either account.
    switch('ownera')
    api_calls.clear(); lifecycle_calls.clear()
    scan()
    expect(b.locator('#scanLists')).to_be_enabled(timeout=5000)
    expect(b.locator('.scanStatus')).to_contain_text('当前登录账号与页面账号不一致')
    mismatch_calls=[entry for entry in lifecycle_calls
        if '/UserByScreenName' in entry[0] or '/followers/list.json' in entry[0]
        or '/friends/' in entry[0] or entry[0].endswith('/Followers') or entry[0].endswith('/Following')]
    assert not mismatch_calls,mismatch_calls
    mismatch_keys=[
        'relations:ownera','partial:ownera','people:ownera','total:ownera',
        'relations:ownerb','partial:ownerb','people:ownerb','total:ownerb',
    ]
    assert b.evaluate("keys=>chrome.storage.local.get(keys)",mismatch_keys)=={}

    # Returning to a supported route must restore inline-owner lookup for a
    # freshly captured session that arrives without another settings response.
    inline=c.new_page()
    inline.goto('https://x.com/inlineflow')
    inline.wait_for_function('window.__fixtureBootDone===true')
    inline.bring_to_front()
    expect(b.locator('#status')).to_contain_text('@inlineflow',timeout=7000)
    inline.evaluate("()=>history.pushState(null,'','/messages')")
    inline.wait_for_timeout(300)
    lifecycle_calls.clear(); api_calls.clear()
    inline.evaluate("""async()=>{
        history.pushState(null,'','/home');
        document.cookie='ct0=inline-resumed; path=/';
        await fetch('/i/api/graphql/test/UserByScreenName?variables='+
          encodeURIComponent(JSON.stringify({screen_name:'inlineflow'}))+'&features='+encodeURIComponent('{}'),{
            headers:{Authorization:'Bearer inline-resumed','X-Csrf-Token':'inline-resumed'}
        });
    }""")
    expect(b.locator('#status')).to_contain_text('@inlineflow',timeout=7000)
    open_people()
    scan()
    expect(b.locator('#scanLists')).to_be_enabled(timeout=12000)
    expect(b.locator('#totalFans')).to_have_text('1')
    expect(b.locator('.scanStatus')).not_to_contain_text('无法确认当前登录账号')
    inline_saved=b.evaluate("chrome.storage.local.get('relations:inlineflow')")
    assert len(inline_saved['relations:inlineflow'][0]['followers'])==1
    inline_calls=[(auth,csrf) for path,auth,csrf in lifecycle_calls
        if '/UserByScreenName' in path or '/followers/list.json' in path
        or '/friends/' in path or path.endswith('/Followers') or path.endswith('/Following')]
    assert inline_calls and all(auth=='Bearer inline-resumed' and csrf=='inline-resumed'
        for auth,csrf in inline_calls),inline_calls

    # Loading on an unsupported route must still attach the reader after an SPA
    # transition, and capture the session established on the target route.
    spa=c.new_page()
    spa.goto('https://x.com/messages')
    spa.wait_for_function('window.__fixtureBootDone===true')
    spa.bring_to_front()
    lifecycle_calls.clear()
    spa.evaluate("""name=>{
        history.pushState(null,'','/home');
        document.body.innerHTML='<a data-testid="AppTabBar_Profile_Link" href="/'+name+'">Profile</a>'+
          '<main><a href="/'+name+'/followers">1 Followers</a></main>';
    }""",'spaflow')
    expect(b.locator('#status')).to_contain_text('@spaflow',timeout=7000)
    open_people()
    spa.evaluate("""async()=>{
        document.cookie='ct0=spaflow; path=/';
        await fetch('/i/api/1.1/account/settings.json?fixture_account=spaflow',{
            headers:{Authorization:'Bearer spaflow','X-Csrf-Token':'spaflow'}
        });
    }""")
    lifecycle_calls.clear(); api_calls.clear()
    scan()
    expect(b.locator('#scanLists')).to_be_enabled(timeout=12000)
    expect(b.locator('#totalFans')).to_have_text('1')
    spa_saved=b.evaluate("chrome.storage.local.get('relations:spaflow')")
    assert len(spa_saved['relations:spaflow'][0]['followers'])==1
    spa_headers=[entry for entry in lifecycle_calls if '/spaflow' not in entry[0]]
    assert spa_headers and all(auth=='Bearer spaflow' and csrf=='spaflow'
        for _,auth,csrf in spa_headers),spa_headers

    # Leaving a supported route disables fetch/XHR capture and parsing. Returning
    # restores it without accepting headers observed on the unsupported route.
    privacy=c.new_page()
    privacy.goto('https://x.com/privacyflow')
    privacy.wait_for_function('window.__fixtureBootDone===true')
    privacy.bring_to_front()
    expect(b.locator('#status')).to_contain_text('@privacyflow',timeout=7000)
    lifecycle_calls.clear(); api_calls.clear()
    privacy.evaluate("""()=>{
        window.__clones=0;window.__xhrReads=0;
        const clone=Response.prototype.clone;
        Response.prototype.clone=function(){window.__clones++;return clone.call(this)};
        const responseText=Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype,'responseText');
        Object.defineProperty(XMLHttpRequest.prototype,'responseText',{
            configurable:true,enumerable:responseText.enumerable,
            get(){window.__xhrReads++;return responseText.get.call(this)}
        });
        window.__lifecycleProfile=async tag=>{
            const url='/i/api/graphql/test/UserByScreenName?variables='+
              encodeURIComponent(JSON.stringify({screen_name:'privacyflow'}))+
              '&features='+encodeURIComponent('{}');
            await fetch(url,{headers:{Authorization:'Bearer '+tag,'X-Csrf-Token':tag}});
            await new Promise(resolve=>{
                const request=new XMLHttpRequest();
                request.open('GET',url+'&xhr=1');
                request.setRequestHeader('Authorization','Bearer '+tag);
                request.setRequestHeader('X-Csrf-Token',tag);
                request.onload=()=>resolve();
                request.send();
            });
        };
        window.__fixtureSession=tag=>fetch(
            '/i/api/1.1/account/settings.json?fixture_account=privacyflow',
            {headers:{Authorization:'Bearer '+tag,'X-Csrf-Token':tag}});
    }""")
    privacy.evaluate("()=>window.__lifecycleProfile('fixture')")
    privacy.wait_for_timeout(250)
    assert privacy.evaluate('()=>({clones:__clones,xhr:__xhrReads})')=={'clones':1,'xhr':1}
    privacy.evaluate("""()=>{
        history.pushState(null,'','/messages');
        document.body.innerHTML='<main></main>';
    }""")
    privacy.wait_for_timeout(250)
    privacy.evaluate("()=>window.__lifecycleProfile('blocked')")
    privacy.wait_for_timeout(250)
    assert privacy.evaluate('()=>({clones:__clones,xhr:__xhrReads})')=={'clones':1,'xhr':1}
    privacy.evaluate("""()=>{
        window.__lateXhr=new XMLHttpRequest();
        window.__lateXhr.open('GET','/i/api/1.1/account/settings.json');
    }""")
    privacy.evaluate("""name=>{
        history.pushState(null,'','/home');
        document.body.innerHTML='<a data-testid="AppTabBar_Profile_Link" href="/'+name+'">Profile</a>'+
          '<main><a href="/'+name+'/followers">1 Followers</a></main>';
    }""",'privacyflow')
    expect(b.locator('#status')).to_contain_text('@privacyflow',timeout=7000)
    privacy.wait_for_timeout(250)
    lifecycle_calls.clear()
    privacy.evaluate("""()=>new Promise((resolve,reject)=>{
        const xhr=window.__lateXhr;
        xhr.setRequestHeader('Authorization','Bearer late-poison');
        xhr.setRequestHeader('X-Csrf-Token','late-poison');
        xhr.onload=resolve;
        xhr.onerror=()=>reject(new Error('late xhr failed'));
        xhr.send();
    })""")
    late_calls=[entry for entry in lifecycle_calls
        if entry[0]=='/i/api/1.1/account/settings.json']
    assert late_calls==[('/i/api/1.1/account/settings.json','Bearer late-poison','late-poison')],late_calls
    privacy.evaluate("document.cookie='ct0=; Max-Age=0; path=/'")
    lifecycle_calls.clear(); api_calls.clear()
    scan()
    expect(b.locator('#scanLists')).to_be_enabled(timeout=12000)
    expect(b.locator('.scanStatus')).to_contain_text('尚未捕获 X 登录态')
    assert not [entry for entry in lifecycle_calls if '/UserByScreenName' in entry[0]
        or '/followers/list.json' in entry[0] or '/friends/' in entry[0]
        or entry[0].endswith('/Followers') or entry[0].endswith('/Following')],lifecycle_calls
    assert not b.evaluate("chrome.storage.local.get('relations:privacyflow')")
    privacy.evaluate("document.cookie='ct0=resumed; path=/'")
    privacy.evaluate("()=>window.__fixtureSession('resumed')")
    privacy.evaluate("()=>window.__lifecycleProfile('resumed')")
    privacy.wait_for_timeout(250)
    assert privacy.evaluate('()=>({clones:__clones,xhr:__xhrReads})')=={'clones':3,'xhr':2}
    lifecycle_calls.clear()
    scan()
    expect(b.locator('#scanLists')).to_be_enabled(timeout=12000)
    resumed=[(auth,csrf) for path,auth,csrf in lifecycle_calls
        if '/UserByScreenName' in path or '/followers/list.json' in path
        or '/friends/' in path or path.endswith('/Followers') or path.endswith('/Following')]
    assert resumed and all(auth=='Bearer resumed' and csrf=='resumed' for auth,csrf in resumed),resumed

    # A partial-only snapshot must keep confirmed intersections and unknown
    # one-sided relationships consistent across category counts and row labels.
    x.bring_to_front()
    switch('partialview')
    b.wait_for_timeout(150)
    partial_at=b.evaluate('Date.now()')
    b.evaluate("""async at=>{
        await chrome.storage.local.set({
            'partial:partialview':[{
                at,
                followers:[
                    {id:'1',handle:'alpha',name:'Alpha',mutual:false},
                    {id:'2',handle:'beta',name:'Beta',mutual:null}
                ],
                following:[{id:'1',handle:'alpha',name:'Alpha',mutual:null}]
            }],
            'people:partialview':[
                {handle:'alpha',name:'Alpha',badge:'unknown',mutual:false,discovered:at,followed:null,read:true},
                {handle:'beta',name:'Beta',badge:'unknown',mutual:false,discovered:at,followed:null,read:true}
            ]
        });
    }""",partial_at)
    expect(b.locator('[data-person=alpha]')).to_be_visible(timeout=6000)
    expect(b.locator('[data-person=alpha]')).to_contain_text('互相关注')
    expect(b.locator('[data-person=beta] .relation')).to_contain_text('关系未知')
    expect(b.locator('[data-person=beta] [data-backfollow=beta]')).to_have_text('核实回关')
    assert '关系未知' in (b.locator('[data-person=beta] .relation').get_attribute('title') or '')
    click('[data-group=following]')
    expect(b.locator('[data-person=alpha]')).to_contain_text('真互关')
    click('[data-group=mutual]')
    expect(b.locator('[data-person=alpha]')).to_be_visible()
    expect(b.locator('.notice').filter(has_text='只统计已确认关系')).to_be_visible()
    b.evaluate("""async()=>{
        const data=await chrome.storage.local.get('settings');
        await chrome.storage.local.set({settings:{...(data.settings||{}),language:'en'}});
    }""")
    expect(b.locator('.section-head h2')).to_have_text('Mutuals')
    expect(b.locator('[data-person=alpha] .identity .chip')).to_have_text('Unknown')
    b.evaluate("""()=>chrome.runtime.sendMessage({
        type:'meta',account:'partialview',handle:'alpha',id:'1',patch:{white:true}
    })""")
    expect(b.locator('[data-person=alpha] .chip.white')).to_have_text('Whitelist')
    b.evaluate("""()=>chrome.runtime.sendMessage({
        type:'meta',account:'partialview',handle:'alpha',id:'1',patch:{ignored:true}
    })""")
    expect(b.locator('[data-person=alpha] .chip.ignored')).to_have_text('Ignored')
    assert b.locator('.dock').get_attribute('aria-label')=='Navigation'
    click('[data-person=alpha]')
    expect(b.locator('.person').first).to_be_visible()
    expect(b.locator('#panel')).to_contain_text('Relationship')
    click('[data-tab=analysis]')
    expect(b.locator('.section-head h2')).to_have_text('Analysis')
    for key in ['circle','tree','valuation','fun','changes','timeline']:
        click('[data-analysis='+key+']')
        body_text=b.locator('.analysisBody').inner_text()
        assert not any('\u4e00'<=char<='\u9fff' for char in body_text),(key,body_text)
    click('[data-tab=rank]')
    click('[data-board-source=hot]')
    expect(b.locator('.section-head h2')).to_have_text('X global hot posts')
    hot_text=b.locator('#panel').inner_text()
    assert not any('\u4e00'<=char<='\u9fff' for char in hot_text),hot_text
    click('[data-board-source=creators]')
    expect(b.locator('.section-head h2')).to_have_text('Top creators')
    creator_text=b.locator('#panel').inner_text()
    assert not any('\u4e00'<=char<='\u9fff' for char in creator_text),creator_text
    open_people()
    b.evaluate("""async()=>{
        const data=await chrome.storage.local.get('settings');
        await chrome.storage.local.set({settings:{...(data.settings||{}),language:'zh'}});
    }""")
    expect(b.locator('.person').first).to_be_visible()
    expect(b.locator('#panel')).to_contain_text('关系')

    # Restore the historical mutual baseline from the reference plugin backup
    # used by the user's real case: three accounts were mutual in old snapshots,
    # are still followed, and no longer follow back in the current snapshot.
    switch('backupview')
    backup_at=b.evaluate('Date.now()')
    backup_members=[
        {'id':'1234567890123456789','handle':'zkcolab','name':'明明就很桃','badge':'blue'},
        {'id':'2107870605630746626','handle':'holohx','name':'海外 Halo','badge':'blue'},
        {'id':'2034300275838832640','handle':'justjack','name':'JustJack','badge':'blue'},
        {'id':'9000000000000000014','handle':'normalmutual','name':'正常互关','badge':'none'},
    ]
    b.evaluate("""async ({at,members})=>{
        const mutualId='9000000000000000014';
        const row=member=>({...member,mutual:member.id===mutualId});
        const following=members.map(row);
        const followers=[{...members[3],mutual:true}];
        await chrome.storage.local.remove([
            'relations:backupview','partial:backupview','people:backupview',
            'history:backupview','mutual:backupview','meta:backupview'
        ]);
        await chrome.storage.local.set({
            settings:{...(await chrome.storage.local.get('settings')).settings,days:30,language:'zh'},
            'total:backupview':{count:4,approx:false,at},
            'relations:backupview':[{
                at,followers,following,reportedFollowers:4,reportedFollowing:4,
            }],
            'people:backupview':[{
                id:mutualId,handle:'normalmutual',name:'正常互关',badge:'none',
                mutual:false,discovered:at-10000,followed:null,read:true
            }],
            'history:backupview':[{
                at,
                followersTotal:4,followingTotal:4,followersRead:1,followingRead:4,
                mutual:1,unfollowedMe:0,nonFollowback:3,notFollowedBack:0,
                abnormal:0,hasBaseline:false,
                changes:{newFollowers:0,lostFollowers:0,newFollowing:0,
                  removedFollowing:0,newMutual:0,lostMutual:0}
            }],
        });
    }""",{'at':backup_at,'members':backup_members})
    open_people()
    expect(b.locator('[data-group=lost] b')).to_have_text('—',timeout=6000)
    expect(b.locator('[data-group=lost]')).to_be_disabled()

    reference_users={}
    for member in backup_members:
        reference_users[member['id']]={
            'id':member['id'],
            'screenName':member['handle'],
            'name':member['name'],
            'avatar':'',
            'blue':member['badge']=='blue',
            'verifiedType':'',
            'firstSeenAt':backup_at-30000,
            'lastSeenAt':backup_at,
        }
    reference_backup={
        'version':1,
        'exportedAt':datetime.datetime.fromtimestamp(
            backup_at/1000,datetime.timezone.utc
        ).isoformat(),
        'accounts':{
            '900000099':{
                'viewerId':'900000099',
                'handle':'backupview',
                'name':'Backup User',
                'demo':False,
                'users':reference_users,
                'snapshots':[
                    {
                        'id':'current-no-followbacks',
                        'at':backup_at-1000,
                        'complete':True,
                        'mode':'GraphQL',
                        'followingIds':[member['id'] for member in backup_members],
                        'followerIds':[backup_members[3]['id']],
                        'mutualIds':[backup_members[3]['id']],
                    },
                    {
                        'id':'historic-all-mutual',
                        'at':backup_at-2000,
                        'complete':True,
                        'mode':'GraphQL',
                        'followingIds':[member['id'] for member in backup_members],
                        'followerIds':[member['id'] for member in backup_members],
                        'mutualIds':[member['id'] for member in backup_members],
                    },
                ],
                'whitelist':[backup_members[3]['id']],
                'ignored':[],
                'notes':{backup_members[0]['id']:'=1+1 取关测试'},
                'settings':{'dailyCap':999},
                'actionLog':[{'action':'unfollow','userId':backup_members[0]['id']}],
                'dailyActions':{'date':'2026-12-21','count':99},
            }
        },
    }
    reference_path=Path(profile)/'reference-backup.json'
    reference_path.write_text(json.dumps(reference_backup,ensure_ascii=False),encoding='utf-8')
    before_import=b.evaluate("chrome.storage.local.get(null)")
    click('[data-tab=settings]')
    click('details#backupOptions summary')
    with b.expect_file_chooser(timeout=6000) as chooser_info:
        b.locator('#importBackup').click()
    chooser_info.value.set_files(str(reference_path))
    expect(b.locator('.backupStatus')).to_contain_text('已合并参考插件备份',timeout=8000)
    expect(b.locator('.backupStatus')).to_contain_text('4 个历史互关编号')
    expect(b.locator('.backupStatus')).to_contain_text('2 份完整快照')
    after_import=b.evaluate("chrome.storage.local.get(null)")
    assert after_import['settings']==before_import['settings'],(after_import['settings'],before_import['settings'])
    assert after_import.get('paused')==before_import.get('paused')
    backup_ids={member['id'] for member in backup_members}
    assert set(after_import['mutual:backupview']['ids'])==backup_ids
    assert after_import['relations:backupview'][0]['at']==backup_at
    assert after_import['meta:backupview']['id:'+backup_members[0]['id']]['note']=='=1+1 取关测试'
    open_people()
    expect(b.locator('[data-group=lost]')).to_be_enabled(timeout=6000)
    expect(b.locator('[data-group=lost] b')).to_have_text('3')
    click('[data-group=lost]')
    expect(b.locator('.member')).to_have_count(3)
    for handle in ('zkcolab','holohx','justjack'):
        expect(b.locator('[data-person='+handle+']')).to_be_visible()
    expect(b.locator('[data-person=normalmutual]')).to_have_count(0)
    b.evaluate("()=>document.querySelector('.member')?.scrollIntoView({block:'center'})")
    b.screenshot(path=screens/'backup-restored-unfollows.png',animations='disabled')

    # Invalid backups are rejected before any storage write.
    invalid_backup={
        'schema':'beyondv-backup',
        'version':1,
        'exportedAt':'2026-12-21T00:00:00.000Z',
        'records':{
            'settings':{'days':30},
            'relations:backupview':[{'at':backup_at,'followers':[{'bad':True}],'following':[]}],
        },
    }
    invalid_path=Path(profile)/'invalid-backup.json'
    invalid_path.write_text(json.dumps(invalid_backup),encoding='utf-8')
    before_invalid=b.evaluate("chrome.storage.local.get(null)")
    click('[data-tab=settings]')
    click('details#backupOptions summary')
    with b.expect_file_chooser(timeout=6000) as chooser_info:
        b.locator('#importBackup').click()
    chooser_info.value.set_files(str(invalid_path))
    expect(b.locator('.backupStatus.error')).to_be_visible(timeout=6000)
    assert b.evaluate("chrome.storage.local.get(null)")==before_invalid

    # Reproduce a legacy duplicate numeric ID in the actual settings/export path.
    duplicate_id=backup_members[1]['id']
    b.evaluate("""async ({at,id})=>{
        const stored=await chrome.storage.local.get('people:backupview');
        const rows=stored['people:backupview']||[];
        const current=rows.find(row=>row.id===id)||{
            id,handle:'holohx',name:'海外 Halo',badge:'blue',mutual:false,
            discovered:at,followed:null,read:true
        };
        await chrome.storage.local.set({'people:backupview':[
            {...current,id,handle:'holohx',name:'海外 Halo',discovered:at+1000,read:false},
            {...current,id,handle:'holohx_old',name:'旧名字',discovered:at,read:true},
        ]});
    }""",{'at':backup_at,'id':duplicate_id})
    b.wait_for_timeout(250)
    legacy_rows=b.evaluate("chrome.storage.local.get('people:backupview')")
    assert len(legacy_rows['people:backupview'])==2

    # Exporting a full BeyondV backup excludes temporary state and secrets, and
    # includes the restored mutual baseline and metadata.
    if not b.locator('#exportBackup').is_visible():
        click('details#backupOptions summary')
    expect(b.locator('#exportBackup')).to_be_visible()
    expect(b.locator('#exportBackup')).to_be_enabled(timeout=6000)
    try:
        with b.expect_download(timeout=8000) as download_info:
            b.locator('#exportBackup').click()
    except Exception:
        status=b.locator('.backupStatus').inner_text(timeout=2000) if b.locator('.backupStatus').count() else 'no status'
        print('backup export failed:',status,flush=True)
        raise
    exported_path=Path(profile)/'exported-backup.json'
    download_info.value.save_as(str(exported_path))
    exported=json.loads(Path(exported_path).read_text(encoding='utf-8'))
    assert exported['schema']=='beyondv-backup'
    assert exported['records']['mutual:backupview']['established'] is True
    assert set(exported['records']['mutual:backupview']['ids'])==backup_ids
    exported_people=exported['records']['people:backupview']
    duplicate_rows=[row for row in exported_people if row.get('id')==duplicate_id]
    assert len(duplicate_rows)==1,duplicate_rows
    assert duplicate_rows[0]['handle']=='holohx',duplicate_rows[0]
    assert duplicate_rows[0]['name']=='海外 Halo',duplicate_rows[0]
    assert 'paused' not in exported['records']
    assert not any(key.startswith('session:') or key.startswith('feedsieve:') for key in exported['records'])
    expect(b.locator('.backupStatus')).to_contain_text('已导出',timeout=6000)

    c.close()
    server.shutdown()
    server.server_close()

    # A fresh install with no X tab can restore a full BeyondV backup, while a
    # reference-plugin backup still requires an identified X account. English
    # mode also keeps validation errors English instead of leaking raw Chinese.
    with tempfile.TemporaryDirectory() as restore_profile:
        restore_ctx=p.chromium.launch_persistent_context(
            restore_profile,channel='msedge',headless=True,locale='en-US',
            viewport={'width':390,'height':750},
            args=[f'--disable-extensions-except={ext}',f'--load-extension={ext}',
                  '--disable-background-networking'],
        )
        try:
            restore_sw=(restore_ctx.service_workers[0]
                        if restore_ctx.service_workers else restore_ctx.wait_for_event('serviceworker'))
            restore=restore_ctx.pages[0]
            restore.goto(restore_sw.url.rsplit('/',1)[0]+'/popup.html')
            restore.evaluate("async()=>chrome.storage.local.set({settings:{language:'en'}})")
            restore.reload()
            restore.locator('[data-home-tab=settings]').click()
            restore.locator('details#backupOptions summary').click()
            before_reference=restore.evaluate("chrome.storage.local.get(null)")
            with restore.expect_file_chooser(timeout=6000) as chooser_info:
                restore.locator('#importBackup').click()
            chooser_info.value.set_files(str(reference_path))
            reference_error=restore.locator('.backupStatus.error').inner_text(timeout=6000)
            assert reference_error=='Open X and identify the current account before importing a reference-plugin backup.',reference_error
            assert restore.evaluate("chrome.storage.local.get(null)")==before_reference
            expect(restore.locator('#importBackup')).not_to_have_attribute(
                'aria-disabled','true',timeout=6000
            )
            with restore.expect_file_chooser(timeout=6000) as chooser_info:
                restore.locator('#importBackup').click()
            chooser_info.value.set_files(str(exported_path))
            expect(restore.locator('.backupStatus')).to_contain_text(
                '已合并 BeyondV 备份',timeout=8000
            )
            restored=restore.evaluate("async()=>chrome.storage.local.get(['settings','mutual:backupview','relations:backupview'])")
            assert restored['settings']['language']=='zh',restored['settings']
            assert set(restored['mutual:backupview']['ids'])==backup_ids
            restore.evaluate("""async()=>{
                const data=await chrome.storage.local.get('settings');
                await chrome.storage.local.set({settings:{...(data.settings||{}),language:'en'}});
            }""")
            expect(restore.locator('html')).to_have_attribute('lang','en',timeout=6000)
            if not restore.locator('#importBackup').is_visible():
                restore.locator('details#backupOptions summary').click()
            expect(restore.locator('#importBackup')).not_to_have_attribute(
                'aria-disabled','true',timeout=6000
            )
            with restore.expect_file_chooser(timeout=6000) as chooser_info:
                restore.locator('#importBackup').click()
            chooser_info.value.set_files(str(invalid_path))
            error_text=restore.locator('.backupStatus.error').inner_text(timeout=6000)
            assert error_text and not any('\u4e00'<=ch<='\u9fff' for ch in error_text),error_text
        finally:
            restore_ctx.close()
    print('manual scan regression passed')
