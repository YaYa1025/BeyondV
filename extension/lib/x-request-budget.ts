export type XBudgetErrorCode = 'request-limit' | 'rate-limit';

export class XRequestBudgetError extends Error {
  readonly code: XBudgetErrorCode;
  readonly requests: number;
  readonly resetAt: number | null;

  constructor(code: XBudgetErrorCode, message: string, requests: number, resetAt: number | null = null) {
    super(message);
    this.name = 'XRequestBudgetError';
    this.code = code;
    this.requests = requests;
    this.resetAt = resetAt;
  }
}

export function isXRequestBudgetError(error: unknown): error is XRequestBudgetError {
  if (error instanceof XRequestBudgetError) return true;
  if (!(error instanceof Error) || error.name !== 'XRequestBudgetError') return false;
  const code = (error as Error & { code?: unknown }).code;
  return code === 'request-limit' || code === 'rate-limit';
}

export interface RateLimitSnapshot {
  limit: number | null;
  remaining: number | null;
  resetAt: number | null;
}

export type HeaderSource =
  | Pick<Headers, 'get'>
  | Record<string, string | number | null | undefined>;

function headerValue(headers: HeaderSource, name: string): string | null {
  if (typeof (headers as { get?: unknown }).get === 'function') {
    const value = (headers as { get(key: string): string | null }).get(name);
    return typeof value === 'string' ? value : null;
  }
  const wanted = name.toLowerCase();
  for (const [key, value] of Object.entries(headers as Record<string, unknown>)) {
    if (key.toLowerCase() !== wanted) continue;
    return value === null || value === undefined ? null : String(value);
  }
  return null;
}

function nonNegativeInt(value: string | null): number | null {
  if (value === null || value.trim() === '') return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= 0 ? number : null;
}

export function parseRateLimitHeaders(headers: HeaderSource): RateLimitSnapshot {
  const limit = nonNegativeInt(headerValue(headers, 'x-rate-limit-limit'));
  const remaining = nonNegativeInt(headerValue(headers, 'x-rate-limit-remaining'));
  const rawReset = headerValue(headers, 'x-rate-limit-reset');
  let resetAt: number | null = null;
  if (rawReset !== null && rawReset.trim() !== '') {
    const raw = Number(rawReset);
    if (Number.isFinite(raw) && raw > 0) {
      resetAt = Math.round(raw > 1e11 ? raw : raw * 1000);
    }
  }
  return {
    limit: limit !== null && limit > 0 ? limit : null,
    remaining,
    resetAt,
  };
}

export interface XRequestBudgetOptions {
  maxRequests?: number;
  minIntervalMs?: number;
  safeRemaining?: number;
  maxWaitMs?: number;
  maxRetryWaits?: number;
  now?: () => number;
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
}

export interface XRequestBudgetState extends RateLimitSnapshot {
  requests: number;
  maxRequests: number;
  blockedUntil: number;
  retryWaits: number;
  exhausted: boolean;
}

export interface XRequestBudget {
  readonly maxRequests: number;
  acquire(signal: AbortSignal, bucket?: string): Promise<void>;
  observe(status: number, headers: HeaderSource, bucket?: string): RateLimitSnapshot;
  waitForRetry(signal: AbortSignal, bucket?: string): Promise<void>;
  snapshot(bucket?: string): XRequestBudgetState;
}

export function xRequestBucket(url: string, base = 'https://x.com'): string {
  try {
    const parsed = new URL(url, base);
    const parts = parsed.pathname.split('/').filter(Boolean);
    const graphql = parts.indexOf('graphql');
    if (graphql >= 0) {
      const operation = parts[parts.length - 1] || 'graphql';
      return 'gql:' + operation;
    }
    const legacy = parts.indexOf('1.1');
    if (legacy >= 0) return 'rest:' + parts.slice(legacy + 1).join('/');
    return 'path:' + (parsed.pathname || '/');
  } catch {
    return 'default';
  }
}

function abortReason(signal: AbortSignal): Error {
  if (signal.reason instanceof Error) return signal.reason;
  const error = new Error('Aborted');
  error.name = 'AbortError';
  return error;
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) throw abortReason(signal);
}

function defaultSleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(abortReason(signal));
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, Math.max(0, ms));
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortReason(signal));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function boundedInteger(value: number | undefined, fallback: number, min: number, max: number): number {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

export function createXRequestBudget(options: XRequestBudgetOptions = {}): XRequestBudget {
  const maxRequests = boundedInteger(options.maxRequests, 240, 1, 2000);
  const minIntervalMs = boundedInteger(options.minIntervalMs, 100, 0, 5000);
  const safeRemaining = boundedInteger(options.safeRemaining, 3, 0, 100);
  const maxWaitMs = boundedInteger(options.maxWaitMs, 15_000, 0, 60_000);
  const maxRetryWaits = boundedInteger(options.maxRetryWaits, 2, 0, 10);
  const clock = options.now ?? (() => Date.now());
  const sleep = options.sleep ?? defaultSleep;

  let requests = 0;
  let lastStartedAt = Number.NEGATIVE_INFINITY;
  let retryWaits = 0;
  let exhausted = false;
  let lastLimitedBucket: string | null = null;
  let acquireTail: Promise<void> = Promise.resolve();
  const buckets = new Map<string, {
    limit: number | null;
    remaining: number | null;
    resetAt: number | null;
    blockedUntil: number;
  }>();

  const bucketOf = (key: string) => {
    let state = buckets.get(key);
    if (!state) {
      state = {limit: null, remaining: null, resetAt: null, blockedUntil: 0};
      buckets.set(key, state);
    }
    return state;
  };

  const snapshot = (bucket = 'default'): XRequestBudgetState => {
    const state = bucketOf(bucket);
    return {
      limit: state.limit,
      remaining: state.remaining,
      resetAt: state.resetAt,
      blockedUntil: state.blockedUntil,
      requests,
      maxRequests,
      retryWaits,
      exhausted,
    };
  };

  const failTooLong = (target: number) => {
    exhausted = true;
    const seconds = Math.max(1, Math.ceil((target - clock()) / 1000));
    throw new XRequestBudgetError(
      'rate-limit',
      `X 限流预计 ${seconds} 秒后恢复，已停止本次请求`,
      requests,
      target,
    );
  };

  const waitUntil = async (
    target: number,
    signal: AbortSignal,
    state: {remaining: number | null; resetAt: number | null; blockedUntil: number},
  ) => {
    const remainingMs = target - clock();
    if (remainingMs > maxWaitMs) failTooLong(target);
    if (remainingMs > 0) await sleep(remainingMs + 150, signal);
    throwIfAborted(signal);
    state.remaining = null;
    state.resetAt = null;
    state.blockedUntil = 0;
  };

  const acquireNow = async (signal: AbortSignal, bucket: string): Promise<void> => {
    throwIfAborted(signal);
    if (requests >= maxRequests) {
      exhausted = true;
      throw new XRequestBudgetError(
        'request-limit',
        `X 请求已达到本次上限（${maxRequests} 次），已停止本次请求`,
        requests,
        bucketOf(bucket).resetAt,
      );
    }

    const state = bucketOf(bucket);
    const now = clock();
    if (state.resetAt !== null && state.resetAt <= now) {
      state.remaining = null;
      state.resetAt = null;
      if (state.blockedUntil <= now) state.blockedUntil = 0;
    }
    if (state.blockedUntil > now) {
      await waitUntil(state.blockedUntil, signal, state);
    } else if (state.remaining !== null && state.remaining <= safeRemaining) {
      if (state.resetAt !== null && state.resetAt > now) {
        await waitUntil(state.resetAt, signal, state);
      } else {
        exhausted = true;
        throw new XRequestBudgetError(
          'rate-limit',
          'X 请求余量不足，已停止本次请求',
          requests,
          state.resetAt,
        );
      }
    }

    const intervalWait = minIntervalMs - (clock() - lastStartedAt);
    if (intervalWait > 0) await sleep(intervalWait, signal);
    throwIfAborted(signal);
    requests++;
    lastStartedAt = clock();
  };
  const acquire = (signal: AbortSignal, bucket = 'default'): Promise<void> => {
    if (signal.aborted) return Promise.reject(abortReason(signal));
    let settled = false;
    return new Promise<void>((resolve, reject) => {
      const cleanup = () => signal.removeEventListener('abort', onAbort);
      const fail = (error: unknown) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error);
      };
      const succeed = () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve();
      };
      const onAbort = () => fail(abortReason(signal));
      signal.addEventListener('abort', onAbort, {once: true});
      const run = acquireTail.then(async () => {
        if (settled || signal.aborted) {
          fail(abortReason(signal));
          return;
        }
        try {
          await acquireNow(signal, bucket);
          succeed();
        } catch (error) {
          fail(error);
        }
      });
      acquireTail = run.catch(() => undefined);
    });
  };

  const observe = (status: number, headers: HeaderSource, bucket = 'default'): RateLimitSnapshot => {
    const state = bucketOf(bucket);
    const parsed = parseRateLimitHeaders(headers);
    if (parsed.limit !== null) state.limit = parsed.limit;
    if (parsed.remaining !== null) state.remaining = parsed.remaining;
    if (parsed.resetAt !== null) state.resetAt = parsed.resetAt;
    if (status === 429) {
      state.remaining = 0;
      state.blockedUntil = state.resetAt !== null && state.resetAt > clock() ? state.resetAt : clock() + 1500;
      lastLimitedBucket = bucket;
    } else if (status >= 200 && status < 300 && state.remaining !== null && state.remaining > safeRemaining) {
      state.blockedUntil = 0;
    }
    return snapshot(bucket);
  };

  const waitForRetry = async (signal: AbortSignal, bucket?: string): Promise<void> => {
    throwIfAborted(signal);
    const key = bucket ?? lastLimitedBucket ?? 'default';
    const state = bucketOf(key);
    if (retryWaits >= maxRetryWaits) {
      exhausted = true;
      throw new XRequestBudgetError(
        'rate-limit',
        'X 限流重试后仍未恢复，已停止本次请求',
        requests,
        state.resetAt,
      );
    }
    retryWaits++;
    const now = clock();
    if (state.blockedUntil > now) {
      await waitUntil(state.blockedUntil, signal, state);
      return;
    }
    if (state.remaining !== null && state.remaining <= safeRemaining) {
      if (state.resetAt !== null && state.resetAt > now) {
        await waitUntil(state.resetAt, signal, state);
        return;
      }
      exhausted = true;
      throw new XRequestBudgetError(
        'rate-limit',
        'X 请求余量不足，已停止本次请求',
        requests,
        state.resetAt,
      );
    }
    await waitUntil(now + 1200, signal, state);
  };

  return { maxRequests, acquire, observe, waitForRetry, snapshot };
}
