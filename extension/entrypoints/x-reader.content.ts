// Only this small adapter runs in the page world. Never transfer a React object or a response.
type Fiber = {
  return?: Fiber;
  memoizedProps?: {
    liveCounts?: { viewCount?: unknown };
    tweet?: {
      in_reply_to_status_id_str?:string;
      legacy?:{in_reply_to_status_id_str?:string};
      id_str?: string; rest_id?: string;
      views?: { count?: unknown }; view_count?: { count?: unknown };
      user?: {
        screen_name?: string; core?: { screen_name?: string };
        relationship_counts?: { followers?: unknown };
        legacy?: { screen_name?: string; followers_count?: unknown };
        followers_count?: unknown;
      };
    };
  };
};

function fiber(node: Element) {
  const key = Object.keys(node).find(k=>k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$'));
  return key ? (node as unknown as Record<string,Fiber>)[key] : undefined;
}

function count(value: unknown) {
  const n = typeof value==='string' && /^\d+$/.test(value) ? Number(value) : value;
  return typeof n==='number' && Number.isSafeInteger(n) && n>=0 ? n : null;
}

function snapshot(node: Element) {
  let cursor = fiber(node);
  let live: number | null = null;
  for (let depth=0; cursor && depth<36; depth++,cursor=cursor.return) {
    const props = cursor.memoizedProps;
    live ??= count(props?.liveCounts?.viewCount);
    const tweet = props?.tweet;
    const id = tweet?.rest_id ?? tweet?.id_str;
    if (!tweet || !id) continue;
    const user = tweet.user;
    const name = user?.core?.screen_name ?? user?.screen_name ?? user?.legacy?.screen_name;
    if (typeof id!=='string' || !/^\d{1,20}$/.test(id) ||
        typeof name!=='string' || !/^\w{1,15}$/.test(name)) return;
    const followers = count(user?.relationship_counts?.followers ?? user?.legacy?.followers_count ?? user?.followers_count);
    const parent=tweet.in_reply_to_status_id_str??tweet.legacy?.in_reply_to_status_id_str;
    const parentId=typeof parent==='string'&&/^\d{1,20}$/.test(parent)?parent:undefined;
    return {id,name,followers,parentId,views:live ?? count(tweet.views?.count ?? tweet.view_count?.count)};
  }
}

export default defineContentScript({
  matches: ['https://x.com/*','https://twitter.com/*'],
  world: 'MAIN',
  runAt: 'document_start',
  main() {
    document.addEventListener('beyondv:read-counts', event=>{
      const node = event.target;
      if (!(node instanceof Element) || !node.matches('article,[data-testid="tweet"],[role="group"]')) return;
      const data = snapshot(node);
      if (data) node.dispatchEvent(new CustomEvent('beyondv:counts',{detail:JSON.stringify(data)}));
    },true);
  },
});
