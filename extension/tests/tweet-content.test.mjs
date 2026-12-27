import test from 'node:test';
import assert from 'node:assert/strict';

import {
  mergeTweetText,
  parseTweetContent,
  TWEET_EXCERPT_LIMIT,
  TWEET_TEXT_LIMIT,
} from '../lib/tweet-content.ts';

test('优先读取 note_tweet 全文，而不是 legacy 摘要', () => {
  const full = '完整正文'.repeat(120);
  const content = parseTweetContent({
    rest_id: '9001',
    legacy: { id_str: '9001', full_text: '完整正文完整正文...', lang: 'zh' },
    note_tweet: {
      note_tweet_results: {
        result: {
          text: full,
          entity_set: {
            urls: [
              { expanded_url: 'https://example.com/a', url: 'https://t.co/a' },
              { expanded_url: 'https://example.com/a', url: 'https://t.co/a' },
            ],
          },
        },
      },
    },
  });
  assert.equal(content.text, full);
  assert.equal(content.textKind, 'full');
  assert.equal(content.excerpt, full.slice(0, TWEET_EXCERPT_LIMIT));
  assert.equal(content.language, 'zh');
  assert.deepEqual(content.links, ['https://example.com/a']);
  assert.deepEqual(content.linkTargets, [{
    display: 'https://t.co/a',
    target: 'https://example.com/a',
  }]);
});

test('普通帖 full_text 超过 180 字仍保留完整正文', () => {
  const full = 'a'.repeat(250);
  const content = parseTweetContent({ legacy: { full_text: full } });
  assert.equal(content.text, full);
  assert.equal(content.textKind, 'full');
  assert.equal(content.excerpt, full.slice(0, 180));
});

test('超过存储上限时明确标记 excerpt 并截断到上限', () => {
  const huge = '字'.repeat(TWEET_TEXT_LIMIT + 50);
  const content = parseTweetContent({
    note_tweet: { note_tweet_results: { result: { text: huge } } },
    legacy: { full_text: 'legacy' },
  });
  assert.equal(content.text?.length, TWEET_TEXT_LIMIT);
  assert.equal(content.textKind, 'excerpt');
  assert.equal(content.excerpt?.length, TWEET_EXCERPT_LIMIT);
});

test('X 标记 truncated 且没有 note_tweet 时只按摘要处理', () => {
  const legacyTruncated = parseTweetContent({
    legacy: {full_text: '服务器只返回了开头的摘要', truncated: true},
  });
  assert.equal(legacyTruncated.text, '服务器只返回了开头的摘要');
  assert.equal(legacyTruncated.textKind, 'excerpt');

  const tweetTruncated = parseTweetContent({
    full_text: '另一条被截断的摘要',
    truncated: true,
  });
  assert.equal(tweetTruncated.textKind, 'excerpt');

  const withNote = parseTweetContent({
    legacy: {full_text: '短摘要', truncated: true},
    note_tweet: {note_tweet_results: {result: {text: '完整的长文正文'}}},
  });
  assert.equal(withNote.text, '完整的长文正文');
  assert.equal(withNote.textKind, 'full');
});

test('无正文时标记 unavailable，不伪造空全文', () => {
  const content = parseTweetContent({ legacy: { lang: 'en' } });
  assert.equal(content.textKind, 'unavailable');
  assert.equal(content.text, undefined);
  assert.equal(content.excerpt, undefined);
  assert.equal(content.language, 'en');
  assert.equal(parseTweetContent(null).textKind, 'unavailable');
});

test('媒体说明、链接、引用、回复和转帖标记', () => {
  const content = parseTweetContent({
    legacy: {
      full_text: '正文',
      lang: 'zh-CN',
      in_reply_to_status_id_str: '77',
      quoted_status_id_str: '88',
      retweeted_status_id_str: '99',
      entities: {
        urls: [
          { expanded_url: 'https://example.com/ok' },
          { expanded_url: 'https://example.com/ok' },
          { url: 'https://t.co/full' },
          { expanded_url: 'javascript:alert(1)' },
          { expanded_url: 'ftp://example.com/no' },
        ],
        media: [
          { ext_alt_text: '图表说明' },
          { ext_alt_text: '图表说明' },
          { ext_alt_text: '  ' },
        ],
      },
    },
  });
  assert.equal(content.language, 'zh-CN');
  assert.deepEqual(content.links, ['https://example.com/ok', 'https://t.co/full']);
  assert.equal(content.hasMedia, true);
  assert.deepEqual(content.mediaAlt, ['图表说明']);
  assert.equal(content.quoteId, '88');
  assert.equal(content.isQuote, true);
  assert.equal(content.parentId, '77');
  assert.equal(content.isReply, true);
  assert.equal(content.isRepost, true);

  const noMedia = parseTweetContent({
    legacy: { full_text: '正文', entities: { media: [] } },
  });
  assert.equal(noMedia.hasMedia, undefined);
});

test('兼容 TweetWithVisibilityResults 包装和 quoted_status_result', () => {
  const full = '包装后的正文';
  const content = parseTweetContent({
    __typename: 'TweetWithVisibilityResults',
    tweet: {
      rest_id: '9100',
      legacy: {
        full_text: '旧摘要',
        quoted_status_result: { result: { rest_id: '9200' } },
      },
      note_tweet: { note_tweet_results: { result: { text: full } } },
    },
  });
  assert.equal(content.text, full);
  assert.equal(content.textKind, 'full');
  assert.equal(content.quoteId, '9200');
  assert.equal(content.isQuote, true);
});

test('兼容嵌套引用、quotedRefResult 和数字引用编号', () => {
  const nested = parseTweetContent({
    legacy: {full_text: '正文'},
    nested_quoted_tweet_results: {result: {rest_id: '9301'}},
  });
  assert.equal(nested.quoteId, '9301');
  assert.equal(nested.isQuote, true);

  const ref = parseTweetContent({
    legacy: {full_text: '正文'},
    quotedRefResult: {result: {rest_id: '9302'}},
  });
  assert.equal(ref.quoteId, '9302');
  assert.equal(ref.isQuote, true);

  const numeric = parseTweetContent({
    legacy: {full_text: '正文', quoted_status_id: 9303},
  });
  assert.equal(numeric.quoteId, '9303');
  assert.equal(numeric.isQuote, true);
});

test('合并时全文优先于摘要，摘要不能覆盖已有全文', () => {
  const full = { text: '完整正文', textKind: 'full', excerpt: '完整正文' };
  const excerpt = { text: '页面摘要', textKind: 'excerpt', excerpt: '页面摘要' };
  const unavailable = { textKind: 'unavailable' };

  assert.deepEqual(mergeTweetText(full, excerpt), full);
  assert.deepEqual(mergeTweetText(excerpt, full), full);
  assert.deepEqual(mergeTweetText(full, unavailable), full);
  assert.deepEqual(mergeTweetText(undefined, excerpt), excerpt);
  assert.deepEqual(mergeTweetText(full, { text: '更新后的全文', textKind: 'full' }), {
    text: '更新后的全文',
    textKind: 'full',
  });
});

test('旧版仅摘要记录与无正文合并时升级为合法摘要', () => {
  const legacy = { excerpt: '旧版摘要' };
  const unavailable = { textKind: 'unavailable' };
  const expected = { excerpt: '旧版摘要', text: '旧版摘要', textKind: 'excerpt' };
  assert.deepEqual(mergeTweetText(legacy, unavailable), expected);
  assert.deepEqual(mergeTweetText(unavailable, legacy), expected);
});
