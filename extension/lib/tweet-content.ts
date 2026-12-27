export const TWEET_TEXT_LIMIT = 20_000;
export const TWEET_EXCERPT_LIMIT = 180;
const LINK_LIMIT = 20;
const LINK_TEXT_LIMIT = 2048;
const MEDIA_ALT_LIMIT = 20;
const MEDIA_ALT_TEXT_LIMIT = 1000;

type Json = Record<string, unknown>;

function obj(value: unknown): Json | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Json
    : null;
}

function text(value: unknown): string {
  return typeof value === 'string'
    ? value
    : typeof value === 'number' && Number.isFinite(value)
      ? String(value)
      : '';
}

function unwrap(value: unknown): Json | null {
  let tweet = obj(value);
  if (!tweet) return null;
  for (let depth = 0; depth < 2; depth++) {
    if (tweet.__typename === 'TweetWithVisibilityResults' && obj(tweet.tweet)) {
      tweet = obj(tweet.tweet)!;
      continue;
    }
    const nested = obj(tweet.tweet);
    if (!obj(tweet.legacy) && nested && obj(nested.legacy)) {
      tweet = nested;
      continue;
    }
    break;
  }
  return tweet;
}

function entitySets(tweet: Json, legacy: Json, note: Json | null): Json[] {
  const sets: Json[] = [];
  for (const candidate of [
    legacy.entities,
    legacy.extended_entities,
    tweet.entities,
    tweet.extended_entities,
    note?.entity_set,
  ]) {
    const set = obj(candidate);
    if (set && !sets.includes(set)) sets.push(set);
  }
  return sets;
}

function linksOf(tweet: Json, legacy: Json, note: Json | null): {
  links: string[];
  targets: Array<{ display: string; target: string }>;
} {
  const links: string[] = [];
  const targets: Array<{ display: string; target: string }> = [];
  const seen = new Set<string>();
  const seenTargets = new Set<string>();
  for (const set of entitySets(tweet, legacy, note)) {
    const urls = set.urls;
    if (!Array.isArray(urls)) continue;
    for (const raw of urls) {
      const entry = obj(raw);
      if (!entry) continue;
      const target = text(entry.expanded_url) || text(entry.unwound_url) || text(entry.url);
      if (!/^https?:\/\//i.test(target) || target.length > LINK_TEXT_LIMIT || seen.has(target)) continue;
      const displayCandidate = text(entry.url);
      const display = /^https?:\/\//i.test(displayCandidate) && displayCandidate.length <= LINK_TEXT_LIMIT
        ? displayCandidate
        : target;
      seen.add(target);
      links.push(target);
      const key = `${display}\u0000${target}`;
      if (!seenTargets.has(key)) {
        seenTargets.add(key);
        targets.push({ display, target });
      }
      if (links.length >= LINK_LIMIT) return { links, targets };
    }
  }
  return { links, targets };
}

function mediaOf(tweet: Json, legacy: Json, note: Json | null): { hasMedia: boolean; mediaAlt: string[] } {
  let hasMedia = false;
  const mediaAlt: string[] = [];
  const seenAlt = new Set<string>();
  for (const set of entitySets(tweet, legacy, note)) {
    if (!Array.isArray(set.media) || !set.media.length) continue;
    hasMedia = true;
    for (const raw of set.media) {
      const entry = obj(raw);
      const alt = text(entry?.ext_alt_text).trim();
      if (!alt || alt.length > MEDIA_ALT_TEXT_LIMIT || seenAlt.has(alt)) continue;
      seenAlt.add(alt);
      mediaAlt.push(alt);
      if (mediaAlt.length >= MEDIA_ALT_LIMIT) return { hasMedia, mediaAlt };
    }
  }
  return { hasMedia, mediaAlt };
}

function validId(value: unknown): string {
  const raw = text(value);
  return /^\d{1,20}$/.test(raw) ? raw : '';
}

function idOfResult(value: unknown): string {
  let node = obj(value);
  if (!node) return '';
  for (let depth = 0; depth < 3; depth++) {
    const result = obj(node.result);
    if (result) {
      node = result;
      continue;
    }
    const tweet = obj(node.tweet);
    if (tweet) {
      node = tweet;
      continue;
    }
    break;
  }
  const legacy = obj(node.legacy);
  return validId(node.rest_id) || validId(node.id_str) ||
    validId(legacy?.id_str) || validId(legacy?.id) || validId(node.id);
}

function quoteCandidates(tweet: Json, legacy: Json): unknown[] {
  return [
    legacy.quoted_status_result,
    tweet.quoted_status_result,
    tweet.nested_quoted_tweet_results,
    legacy.nested_quoted_tweet_results,
    tweet.quotedRefResult,
    legacy.quotedRefResult,
  ];
}

function cleanLanguage(value: unknown): string {
  const raw = text(value).trim();
  return /^[A-Za-z]{2,8}(?:[-_][A-Za-z0-9]{1,8})?$/.test(raw) ? raw.slice(0, 32) : '';
}

export interface TweetContent {
  excerpt?: string;
  text?: string;
  textKind: 'full' | 'excerpt' | 'unavailable';
  language?: string;
  links?: string[];
  linkTargets?: Array<{ display: string; target: string }>;
  mediaAlt?: string[];
  hasMedia?: boolean;
  quoteId?: string;
  parentId?: string;
  isReply?: boolean;
  isQuote?: boolean;
  isRepost?: boolean;
}

type TweetTextFields = {
  excerpt?: string;
  text?: string;
  textKind?: TweetContent['textKind'];
};

function normalizedTweetText(value: TweetTextFields | undefined): TweetTextFields {
  if (!value) return {};
  const excerpt = value.excerpt || undefined;
  const text = value.text || undefined;
  if (text) {
    return {
      ...(excerpt ? { excerpt } : {}),
      text,
      textKind: value.textKind === 'full' ? 'full' : 'excerpt',
    };
  }
  if (excerpt) return { excerpt, text: excerpt, textKind: 'excerpt' };
  if (value.textKind === 'unavailable') return { textKind: 'unavailable' };
  return {};
}

export function parseTweetContent(value: unknown): TweetContent {
  const tweet = unwrap(value);
  if (!tweet) return { textKind: 'unavailable' };
  const legacy = obj(tweet.legacy) ?? {};
  const details = obj(tweet.details);
  const noteResult = obj(obj(obj(tweet.note_tweet)?.note_tweet_results)?.result);
  const noteText = text(noteResult?.text);
  const rawText = noteText ||
    text(legacy.full_text) ||
    text(tweet.full_text) ||
    text(details?.full_text);

  const content: TweetContent = {
    textKind: 'unavailable',
  };
  if (rawText) {
    const clipped = rawText.length > TWEET_TEXT_LIMIT;
    const serverTruncated = !noteText && (legacy.truncated === true || tweet.truncated === true);
    content.excerpt = rawText.slice(0, TWEET_EXCERPT_LIMIT);
    content.text = clipped ? rawText.slice(0, TWEET_TEXT_LIMIT) : rawText;
    content.textKind = clipped || serverTruncated ? 'excerpt' : 'full';
  }

  const language = cleanLanguage(legacy.lang) || cleanLanguage(tweet.lang) || cleanLanguage(details?.lang);
  if (language) content.language = language;

  const linkData = linksOf(tweet, legacy, noteResult);
  if (linkData.links.length) content.links = linkData.links;
  if (linkData.targets.length) content.linkTargets = linkData.targets;

  const media = mediaOf(tweet, legacy, noteResult);
  if (media.hasMedia) content.hasMedia = true;
  if (media.mediaAlt.length) content.mediaAlt = media.mediaAlt;

  const quotes = quoteCandidates(tweet, legacy);
  const quoteId = validId(legacy.quoted_status_id_str) ||
    validId(tweet.quoted_status_id_str) ||
    validId(legacy.quoted_status_id) ||
    validId(tweet.quoted_status_id) ||
    quotes.map(idOfResult).find(Boolean) || '';
  if (quoteId) content.quoteId = quoteId;
  if (quoteId || quotes.some(value => obj(value) !== null) ||
      legacy.is_quote_status === true || tweet.is_quote_status === true) {
    content.isQuote = true;
  }

  const parentId = validId(legacy.in_reply_to_status_id_str) ||
    validId(tweet.in_reply_to_status_id_str) ||
    validId(legacy.in_reply_to_status_id);
  if (parentId) content.parentId = parentId;
  if (parentId || text(legacy.in_reply_to_screen_name) || text(legacy.in_reply_to_user_id_str)) {
    content.isReply = true;
  }

  if (
    obj(legacy.retweeted_status_result) ||
    obj(tweet.retweeted_status_result) ||
    validId(legacy.retweeted_status_id_str) ||
    validId(tweet.retweeted_status_id_str)
  ) {
    content.isRepost = true;
  }
  return content;
}

export function mergeTweetText(
  previous: TweetTextFields | undefined,
  incoming: TweetTextFields,
): TweetTextFields {
  const rank = (kind?: TweetContent['textKind']) =>
    kind === 'full' ? 2 : kind === 'excerpt' ? 1 : 0;
  const prev = normalizedTweetText(previous);
  const next = normalizedTweetText(incoming);
  const previousRank = rank(prev.textKind);
  const incomingRank = rank(next.textKind);
  if (previousRank > incomingRank) return prev;
  if (previousRank === 0 && incomingRank === 0 && !next.textKind && prev.textKind) return prev;
  return next;
}
