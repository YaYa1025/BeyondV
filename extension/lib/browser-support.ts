type NativeStorageArea = {
  get(keys?: string | string[] | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
};

type BrowserLike = {
  sidePanel?: {
    open?: unknown;
    setPanelBehavior?: unknown;
  };
  storage?: {
    session?: Partial<NativeStorageArea>;
  };
};

export interface SessionStore {
  get(keys?: string | string[] | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
}

function apiOf(value?: unknown): BrowserLike | undefined {
  if (value) return value as BrowserLike;
  const globals = globalThis as {browser?: BrowserLike; chrome?: BrowserLike};
  return globals.browser ?? globals.chrome;
}

function nativeSession(api?: unknown): NativeStorageArea | null {
  const session = apiOf(api)?.storage?.session;
  if (!session ||
      typeof session.get !== 'function' ||
      typeof session.set !== 'function' ||
      typeof session.remove !== 'function') return null;
  return session as NativeStorageArea;
}

export function supportsSidePanel(api?: unknown): boolean {
  const sidePanel = apiOf(api)?.sidePanel;
  return typeof sidePanel?.open === 'function' &&
    typeof sidePanel.setPanelBehavior === 'function';
}

export function supportsSessionStorage(api?: unknown): boolean {
  return nativeSession(api) !== null;
}

export function createSessionStore(api?: unknown): SessionStore {
  const memory = new Map<string, unknown>();
  let native: NativeStorageArea | null = nativeSession(api);

  function memoryGet(keys?: string | string[] | null): Record<string, unknown> {
    if (keys === null || keys === undefined) {
      return Object.fromEntries(memory);
    }
    const wanted = typeof keys === 'string' ? [keys] : keys;
    const out: Record<string, unknown> = {};
    for (const key of wanted) {
      if (memory.has(key)) out[key] = memory.get(key);
    }
    return out;
  }

  return {
    async get(keys) {
      if (native) {
        try {
          return await native.get(keys);
        } catch {
          native = null;
        }
      }
      return memoryGet(keys);
    },
    async set(items) {
      if (native) {
        try {
          await native.set(items);
          return;
        } catch {
          native = null;
        }
      }
      for (const [key, value] of Object.entries(items)) memory.set(key, value);
    },
    async remove(keys) {
      if (native) {
        try {
          await native.remove(keys);
          return;
        } catch {
          native = null;
        }
      }
      for (const key of typeof keys === 'string' ? [keys] : keys) memory.delete(key);
    },
  };
}
