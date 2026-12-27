const reservedTopLevel = new Set([
  'home','explore','search','notifications','messages','compose','login','logout','signup','signin','signout',
  'chat','calls','history',
  'account','accounts','switch_account','settings','i','jobs','premium','verified','monetization','creator','creators',
  'bookmarks','lists','communities','community','grok','spaces','topics','hashtag','intent','share','download',
  'privacy','tos','terms','help','about','contact','contacts','connect_people','who_to_follow','suggested','people',
  'followers','following','mutual_followers','profile','oauth','authorize','sessions','security','accessibility',
  'personalization','your_twitter_data','additional_resources','user_consents','ads','business','developers',
  'resources','status','statuses','tweet','try','error','404','unsupported','floating_conversation','web','flight',
  'cards','intents','rules','policy','dpa','brand','pro','projects','subs','preferences','safety','download_your_data',
]);

export function profileHandle(value:string){
  const account=value.toLowerCase();
  return /^[a-z0-9_]{1,15}$/.test(account)&&!reservedTopLevel.has(account);
}

export function supported(url:string){
  let page:URL;
  try { page=new URL(url); } catch { return false; }
  if(!['https://x.com','https://twitter.com'].includes(page.origin)) return false;
  const path=page.pathname.toLowerCase().replace(/\/+$/,'')||'/';
  const parts=path.split('/').filter(Boolean);
  const preview=/^#beyondv-[a-f0-9-]{36}$/.test(page.hash);
  if(!parts.length) return true;
  if(parts.length===1){
    return parts[0]==='home'||parts[0]==='search'||parts[0]==='notifications'||profileHandle(parts[0]!);
  }
  if(parts.length===2){
    if(parts[0]==='notifications'&&['mentions','verified'].includes(parts[1]!)) return true;
    if(!profileHandle(parts[0]!)) return false;
    if(['followers','verified_followers'].includes(parts[1]!)) return true;
    return parts[1]==='following'&&preview;
  }
  if(parts.length===3){
    if(parts.join('/')==='explore/tabs/trending') return preview;
    return profileHandle(parts[0]!)&&parts[1]==='status'&&/^\d{1,20}$/.test(parts[2]!);
  }
  return false;
}
export function topPage(sender:{frameId?:number;url?:string;tab?:{id?:number}}){
  return sender.frameId===0&&sender.tab?.id!==undefined&&!!sender.url&&supported(sender.url);
}
export function panel(url:string|undefined,base:string){
  return url===base||url===base+'?panel';
}
