import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createSessionStore,
  supportsSessionStorage,
  supportsSidePanel,
} from '../lib/browser-support.ts';

function fakeSession() {
  const values = new Map();
  return {
    values,
    area: {
      async get(keys) {
        if (keys === null || keys === undefined) return Object.fromEntries(values);
        const list = typeof keys === 'string' ? [keys] : keys;
        return Object.fromEntries(list.filter(key => values.has(key)).map(key => [key, values.get(key)]));
      },
      async set(items) {
        for (const [key, value] of Object.entries(items)) values.set(key, value);
      },
      async remove(keys) {
        for (const key of typeof keys === 'string' ? [keys] : keys) values.delete(key);
      },
    },
  };
}

test('缺少 sidePanel 或接口不完整时使用浮窗', () => {
  assert.equal(supportsSidePanel({}), false);
  assert.equal(supportsSidePanel({ sidePanel: { open() {} } }), false);
  assert.equal(supportsSidePanel({ sidePanel: { open() {}, setPanelBehavior() {} } }), true);
});

test('识别可用的 storage.session', () => {
  const { area } = fakeSession();
  assert.equal(supportsSessionStorage({}), false);
  assert.equal(supportsSessionStorage({ storage: { session: { get: area.get, set: area.set } } }), false);
  assert.equal(supportsSessionStorage({ storage: { session: area } }), true);
});

test('缺少 storage.session 时使用内存会话存储且不写本地存储', async () => {
  const local = {
    async get() { throw new Error('local storage must not be used'); },
    async set() { throw new Error('local storage must not be used'); },
    async remove() { throw new Error('local storage must not be used'); },
  };
  const store = createSessionStore({ storage: { local } });
  await store.set({'follow:alice': {target: 'mira', busy: true}, other: 1});
  assert.deepEqual(await store.get('follow:alice'), {'follow:alice': {target: 'mira', busy: true}});
  assert.deepEqual(await store.get(['follow:alice', 'missing']), {'follow:alice': {target: 'mira', busy: true}});
  assert.deepEqual(await store.get(null), {'follow:alice': {target: 'mira', busy: true}, other: 1});
  await store.remove(['follow:alice', 'other']);
  assert.deepEqual(await store.get(null), {});
});

test('优先使用浏览器会话存储并在调用失败时降级', async () => {
  const { area, values } = fakeSession();
  const store = createSessionStore({ storage: { session: area } });
  await store.set({'follow:alice': {target: 'mira'}});
  assert.deepEqual(values.get('follow:alice'), {target: 'mira'});
  assert.deepEqual(await store.get('follow:alice'), {'follow:alice': {target: 'mira'}});

  const broken = {
    async get() { throw new Error('unavailable'); },
    async set() { throw new Error('unavailable'); },
    async remove() { throw new Error('unavailable'); },
  };
  const fallback = createSessionStore({ storage: { session: broken } });
  await fallback.set({'follow:alice': {target: 'mira'}});
  assert.deepEqual(await fallback.get('follow:alice'), {'follow:alice': {target: 'mira'}});
  await fallback.remove('follow:alice');
  assert.deepEqual(await fallback.get(null), {});
});

test('只有 Chrome 全局对象时仍识别侧栏与会话存储', async () => {
  const { area, values } = fakeSession();
  const browserDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'browser');
  const chromeDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'chrome');
  try {
    Object.defineProperty(globalThis, 'browser', { value: undefined, configurable: true, writable: true });
    Object.defineProperty(globalThis, 'chrome', {
      value: {
        sidePanel: { open() {}, setPanelBehavior() {} },
        storage: { session: area },
      },
      configurable: true,
      writable: true,
    });
    assert.equal(supportsSidePanel(), true);
    assert.equal(supportsSessionStorage(), true);
    const store = createSessionStore();
    await store.set({'follow:alice': {target: 'mira'}});
    assert.deepEqual(values.get('follow:alice'), {target: 'mira'});
    assert.deepEqual(await store.get('follow:alice'), {'follow:alice': {target: 'mira'}});
  } finally {
    if (browserDescriptor) Object.defineProperty(globalThis, 'browser', browserDescriptor);
    else delete globalThis.browser;
    if (chromeDescriptor) Object.defineProperty(globalThis, 'chrome', chromeDescriptor);
    else delete globalThis.chrome;
  }
});
