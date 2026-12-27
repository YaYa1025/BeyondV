import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createXRequestBudget,
  isXRequestBudgetError,
  parseRateLimitHeaders,
  XRequestBudgetError,
  xRequestBucket,
} from '../lib/x-request-budget.ts';

function fakeClock(start = 1_700_000_000_000) {
  let time = start;
  const sleeps = [];
  return {
    now: () => time,
    sleep: async (ms, signal) => {
      if (signal.aborted) throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
      sleeps.push(ms);
      time += ms;
    },
    advance: ms => { time += ms; },
    sleeps,
    current: () => time,
  };
}

const headers = values => new Headers(values);
const signal = () => new AbortController().signal;

test('解析 X 限流响应头，兼容 Headers、普通对象和毫秒 reset', () => {
  assert.deepEqual(
    parseRateLimitHeaders(headers({
      'x-rate-limit-limit': '15',
      'x-rate-limit-remaining': '7',
      'x-rate-limit-reset': '1700000000',
    })),
    {limit: 15, remaining: 7, resetAt: 1_700_000_000_000},
  );
  assert.deepEqual(
    parseRateLimitHeaders({
      'X-Rate-Limit-Limit': '50',
      'X-Rate-Limit-Remaining': '0',
      'X-Rate-Limit-Reset': '1700000000000',
    }),
    {limit: 50, remaining: 0, resetAt: 1_700_000_000_000},
  );
  assert.deepEqual(parseRateLimitHeaders({}), {limit: null, remaining: null, resetAt: null});
  assert.deepEqual(
    parseRateLimitHeaders({'x-rate-limit-limit': '0', 'x-rate-limit-remaining': '-1', 'x-rate-limit-reset': 'bad'}),
    {limit: null, remaining: null, resetAt: null},
  );
});

test('按 X 接口端点划分限流桶', () => {
  assert.equal(xRequestBucket('/i/api/graphql/abc/Followers'), 'gql:Followers');
  assert.equal(xRequestBucket('https://api.x.com/graphql/abc/SearchTimeline?x=1'), 'gql:SearchTimeline');
  assert.equal(xRequestBucket('/i/api/1.1/followers/list.json?cursor=-1'), 'rest:followers/list.json');
  assert.equal(xRequestBucket('https://api.x.com/1.1/friendships/create.json'), 'rest:friendships/create.json');
  assert.equal(xRequestBucket('/i/jf/'), 'path:/i/jf/');
  assert.equal(xRequestBucket('http://['), 'default');
});

test('请求计数、最小间隔和请求上限', async () => {
  const clock = fakeClock();
  const budget = createXRequestBudget({
    maxRequests: 2,
    minIntervalMs: 100,
    now: clock.now,
    sleep: clock.sleep,
  });
  const abort = signal();
  await budget.acquire(abort);
  assert.equal(budget.snapshot().requests, 1);
  await budget.acquire(abort);
  assert.equal(budget.snapshot().requests, 2);
  assert.deepEqual(clock.sleeps, [100]);
  await assert.rejects(
    () => budget.acquire(abort),
    error => error instanceof XRequestBudgetError &&
      error.code === 'request-limit' &&
      isXRequestBudgetError(error) &&
      /上限/.test(error.message),
  );
  assert.equal(budget.snapshot().exhausted, true);
});

test('并发请求仍受请求上限和最小间隔约束', async () => {
  const clock = fakeClock();
  const budget = createXRequestBudget({
    maxRequests: 2,
    minIntervalMs: 100,
    now: clock.now,
    sleep: clock.sleep,
  });
  const abort = signal();
  const results = await Promise.allSettled([
    budget.acquire(abort),
    budget.acquire(abort),
    budget.acquire(abort),
  ]);
  assert.deepEqual(results.map(result => result.status), ['fulfilled', 'fulfilled', 'rejected']);
  assert.equal(results[2].reason instanceof XRequestBudgetError, true);
  assert.equal(results[2].reason.code, 'request-limit');
  assert.equal(budget.snapshot().requests, 2);
  assert.deepEqual(clock.sleeps, [100]);
});

test('接近限流时等待 reset 恢复，reset 太远则停止', async () => {
  const clock = fakeClock();
  const budget = createXRequestBudget({
    minIntervalMs: 0,
    maxWaitMs: 15_000,
    safeRemaining: 3,
    now: clock.now,
    sleep: clock.sleep,
  });
  const abort = signal();
  const bucket = 'gql:Followers';
  const resetSoon = clock.current() + 5_000;
  budget.observe(200, headers({
    'x-rate-limit-limit': '15',
    'x-rate-limit-remaining': '2',
    'x-rate-limit-reset': String(Math.floor(resetSoon / 1000)),
  }), bucket);
  assert.equal(budget.snapshot(bucket).remaining, 2);
  await budget.acquire(abort, bucket);
  assert.ok(clock.sleeps.length === 1 && clock.sleeps[0] >= 5_000, clock.sleeps);
  assert.equal(budget.snapshot(bucket).remaining, null);
  assert.equal(budget.snapshot(bucket).resetAt, null);

  const resetFar = clock.current() + 120_000;
  budget.observe(200, headers({
    'x-rate-limit-limit': '15',
    'x-rate-limit-remaining': '1',
    'x-rate-limit-reset': String(Math.floor(resetFar / 1000)),
  }), bucket);
  await assert.rejects(
    () => budget.acquire(abort, bucket),
    error => error instanceof XRequestBudgetError &&
      error.code === 'rate-limit' &&
      error.resetAt === Math.floor(resetFar / 1000) * 1000 &&
      /X 限流预计/.test(error.message),
  );
});

test('不同端点的限流桶互不误伤', async () => {
  const clock = fakeClock();
  const budget = createXRequestBudget({
    minIntervalMs: 0,
    maxWaitMs: 1000,
    now: clock.now,
    sleep: clock.sleep,
  });
  const abort = signal();
  const resetFar = clock.current() + 60_000;
  budget.observe(200, headers({
    'x-rate-limit-limit': '15',
    'x-rate-limit-remaining': '0',
    'x-rate-limit-reset': String(Math.floor(resetFar / 1000)),
  }), 'rest:followers/list.json');
  await assert.rejects(() => budget.acquire(abort, 'rest:followers/list.json'));
  await budget.acquire(abort, 'gql:Followers');
  assert.equal(budget.snapshot('gql:Followers').requests, 1);
});

test('请求余量不足且没有 reset 时立即停止', async () => {
  const clock = fakeClock();
  const budget = createXRequestBudget({minIntervalMs: 0, now: clock.now, sleep: clock.sleep});
  const abort = signal();
  budget.observe(200, headers({'x-rate-limit-remaining': '2'}), 'gql:Followers');
  await assert.rejects(
    () => budget.acquire(abort, 'gql:Followers'),
    error => error instanceof XRequestBudgetError &&
      error.code === 'rate-limit' &&
      /余量不足/.test(error.message),
  );
});

test('429 记录阻塞时间，有限次等待后恢复或停止', async () => {
  const clock = fakeClock();
  const budget = createXRequestBudget({
    minIntervalMs: 0,
    maxRetryWaits: 1,
    now: clock.now,
    sleep: clock.sleep,
  });
  const abort = signal();
  const reset = clock.current() + 2_000;
  budget.observe(429, headers({
    'x-rate-limit-limit': '15',
    'x-rate-limit-remaining': '0',
    'x-rate-limit-reset': String(Math.floor(reset / 1000)),
  }), 'rest:followers/list.json');
  const state = budget.snapshot('rest:followers/list.json');
  assert.equal(state.remaining, 0);
  assert.equal(state.blockedUntil, Math.floor(reset / 1000) * 1000);
  await budget.waitForRetry(abort);
  assert.ok(clock.sleeps[0] >= 2_000);
  await budget.acquire(abort, 'rest:followers/list.json');
  budget.observe(429, headers({'x-rate-limit-reset': String(Math.floor((clock.current() + 1000) / 1000))}), 'rest:followers/list.json');
  await assert.rejects(
    () => budget.waitForRetry(abort),
    error => error instanceof XRequestBudgetError && error.code === 'rate-limit' && /重试后仍未恢复/.test(error.message),
  );
});

test('reset 已过期或调用取消时按预期处理', async () => {
  const clock = fakeClock();
  const budget = createXRequestBudget({
    minIntervalMs: 0,
    now: clock.now,
    sleep: clock.sleep,
  });
  const reset = clock.current() + 5_000;
  budget.observe(200, headers({
    'x-rate-limit-limit': '15',
    'x-rate-limit-remaining': '0',
    'x-rate-limit-reset': String(Math.floor(reset / 1000)),
  }), 'gql:Followers');
  clock.advance(6_000);
  await budget.acquire(signal(), 'gql:Followers');
  assert.equal(clock.sleeps.length, 0);

  const aborted = new AbortController();
  aborted.abort();
  await assert.rejects(
    () => budget.acquire(aborted.signal, 'gql:Followers'),
    error => error.name === 'AbortError',
  );
});

test('等待限流 reset 期间取消可中止', async () => {
  let waiting = false;
  const budget = createXRequestBudget({
    minIntervalMs: 0,
    maxWaitMs: 15_000,
    now: () => 1_700_000_000_000,
    sleep: (ms, abort) => new Promise((resolve, reject) => {
      waiting = true;
      const timer = setTimeout(resolve, 2000);
      abort.addEventListener('abort', () => {
        clearTimeout(timer);
        reject(Object.assign(new Error('Aborted'), {name: 'AbortError'}));
      }, {once: true});
    }),
  });
  const resetAt = 1_700_000_000_000 + 5_000;
  budget.observe(429, headers({
    'x-rate-limit-limit': '15',
    'x-rate-limit-remaining': '0',
    'x-rate-limit-reset': String(resetAt / 1000),
  }), 'gql:Followers');
  const controller = new AbortController();
  const wait = budget.waitForRetry(controller.signal, 'gql:Followers');
  assert.equal(waiting, true);
  controller.abort();
  await assert.rejects(wait, error => error.name === 'AbortError');
});

test('排队中的预算取用取消后立即拒绝且不占用量', async () => {
  let started;
  const waiting = new Promise(resolve => {
    started = resolve;
  });
  const budget = createXRequestBudget({
    minIntervalMs: 0,
    maxWaitMs: 15_000,
    now: () => 1_700_000_000_000,
    sleep: (ms, signal) => new Promise((resolve, reject) => {
      started();
      signal.addEventListener('abort', () => {
        reject(Object.assign(new Error('Aborted'), {name: 'AbortError'}));
      }, {once: true});
    }),
  });
  const now = 1_700_000_000_000;
  budget.observe(429, headers({
    'x-rate-limit-limit': '15',
    'x-rate-limit-remaining': '0',
    'x-rate-limit-reset': String((now + 5_000) / 1000),
  }), 'gql:Followers');
  const firstController = new AbortController();
  const first = budget.acquire(firstController.signal, 'gql:Followers');
  await waiting;
  const queuedController = new AbortController();
  const queued = budget.acquire(queuedController.signal, 'gql:Followers');
  queuedController.abort();
  await assert.rejects(
    Promise.race([
      queued,
      new Promise((_, reject) => setTimeout(() => reject(new Error('queued abort timeout')), 100)),
    ]),
    error => error.name === 'AbortError',
  );
  assert.equal(budget.snapshot().requests, 0);
  firstController.abort();
  await assert.rejects(first, error => error.name === 'AbortError');
});

test('取消排队请求后后续请求仍能继续且只计一次', async () => {
  let started;
  const waiting = new Promise(resolve => {
    started = resolve;
  });
  let hold = true;
  const now = 1_700_000_000_000;
  const budget = createXRequestBudget({
    minIntervalMs: 100,
    now: () => now,
    sleep: (ms, signal) => new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(Object.assign(new Error('Aborted'), {name: 'AbortError'}));
        return;
      }
      const onAbort = () => reject(Object.assign(new Error('Aborted'), {name: 'AbortError'}));
      signal.addEventListener('abort', onAbort, {once: true});
      if (hold) {
        hold = false;
        started();
        return;
      }
      signal.removeEventListener('abort', onAbort);
      resolve();
    }),
  });
  await budget.acquire(new AbortController().signal, 'gql:Followers');
  const secondController = new AbortController();
  const second = budget.acquire(secondController.signal, 'gql:Followers');
  await waiting;
  const third = budget.acquire(new AbortController().signal, 'gql:Followers');
  secondController.abort();
  await assert.rejects(second, error => error.name === 'AbortError');
  await third;
  assert.equal(budget.snapshot().requests, 2);
});
