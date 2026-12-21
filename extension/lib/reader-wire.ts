export type WireMessage = {
  kind: 'event' | 'command';
  name: string;
  payload: string;
};

export type ReaderWire = {
  send(message: WireMessage): void;
  onMessage(handler: (message: WireMessage) => void): void;
};

type Direction = 'toReader' | 'toBridge';
type Envelope = {
  source: 'beyondv';
  type: 'wire';
  dir: Direction;
  iv: string;
  data: string;
};

const HELLO_EVENT = 'beyondv-wire-bridge-hello';
const READY_EVENT = 'beyondv-wire-reader-ready';
const KEY_EVENT = 'beyondv-wire-bridge-key';
const MAX_TEXT = 8_000_000;
const MAX_CIPHER = 12_000_000;
const MAX_CIPHER_BASE64 = Math.ceil(MAX_CIPHER / 3) * 4;
const MAX_QUEUE = 256;
const AAD_PREFIX = 'beyondv-wire-v1:';

function captureEnvironment() {
  const subtle = window.crypto.subtle;
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const messageData = Object.getOwnPropertyDescriptor(MessageEvent.prototype, 'data')?.get;
  const messageSource = Object.getOwnPropertyDescriptor(MessageEvent.prototype, 'source')?.get;
  const customDetail = Object.getOwnPropertyDescriptor(CustomEvent.prototype, 'detail')?.get;
  return {
    add: window.addEventListener.bind(window),
    remove: window.removeEventListener.bind(window),
    dispatch: window.dispatchEvent.bind(window),
    post: window.postMessage.bind(window),
    stop: Event.prototype.stopImmediatePropagation,
    CustomEvent: window.CustomEvent,
    origin: location.origin,
    random: window.crypto.getRandomValues.bind(window.crypto),
    importKey: subtle.importKey.bind(subtle),
    encrypt: subtle.encrypt.bind(subtle),
    decrypt: subtle.decrypt.bind(subtle),
    encode: encoder.encode.bind(encoder),
    decode: decoder.decode.bind(decoder),
    stringify: JSON.stringify,
    parse: JSON.parse,
    Bytes: Uint8Array,
    toBase64: window.btoa.bind(window),
    fromBase64: window.atob.bind(window),
    messageData,
    messageSource,
    customDetail,
  };
}

type Environment = ReturnType<typeof captureEnvironment>;

function bytesToBase64Url(env: Environment, bytes: Uint8Array): string {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return env.toBase64(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function base64UrlToBytes(env: Environment, value: string, max: number): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(value) || value.length > max) throw Error('wire-invalid');
  const padded = value.replaceAll('-', '+').replaceAll('_', '/') +
    '='.repeat((4 - value.length % 4) % 4);
  const binary = env.fromBase64(padded);
  const bytes = new env.Bytes(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function randomHex(env: Environment, bytes: number): string {
  const value = new env.Bytes(bytes);
  env.random(value);
  return Array.from(value, byte => byte.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(env: Environment, value: string): Uint8Array {
  if (!/^[0-9a-f]{64}$/.test(value)) throw Error('wire-key');
  const bytes = new env.Bytes(32);
  for (let index = 0; index < bytes.length; index++) {
    bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

function exactBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

function importAesKey(env: Environment, hex: string): Promise<CryptoKey> {
  return env.importKey(
    'raw',
    exactBuffer(hexToBytes(env, hex)),
    { name: 'AES-GCM' },
    false,
    ['encrypt', 'decrypt'],
  );
}

function expectedKind(direction: Direction): WireMessage['kind'] {
  return direction === 'toReader' ? 'command' : 'event';
}

function createMessageLayer(
  env: Environment,
  sendDirection: Direction,
  receiveDirection: Direction,
  key: Promise<CryptoKey>,
): ReaderWire {
  const sendKind = expectedKind(sendDirection);
  const receiveKind = expectedKind(receiveDirection);
  let handler: ((message: WireMessage) => void) | null = null;
  const queuedIncoming: Envelope[] = [];
  const undelivered: WireMessage[] = [];
  let sendSequence = 0;
  let receiveSequence = 0;
  let sendTail: Promise<void> = Promise.resolve();
  let draining = false;

  const valid = (value: unknown): value is WireMessage => {
    const message = value as Partial<WireMessage> | null;
    return !!message &&
      (message.kind === 'event' || message.kind === 'command') &&
      typeof message.name === 'string' && message.name.length > 0 && message.name.length <= 80 &&
      typeof message.payload === 'string' && message.payload.length <= MAX_TEXT;
  };

  const deliver = () => {
    if (!handler) return;
    while (undelivered.length) handler(undelivered.shift()!);
  };

  const queueSend = (message: WireMessage) => {
    sendTail = sendTail.then(async () => {
      if (!valid(message) || message.kind !== sendKind) return;
      const cryptoKey = await key;
      const sequence = ++sendSequence;
      const iv = new env.Bytes(12);
      env.random(iv);
      const plain = env.encode(env.stringify({ sequence, message }));
      const aad = exactBuffer(env.encode(AAD_PREFIX + sendDirection));
      const encrypted = new env.Bytes(await env.encrypt(
        { name: 'AES-GCM', iv: exactBuffer(iv), additionalData: aad },
        cryptoKey,
        exactBuffer(plain),
      ));
      if (encrypted.length > MAX_CIPHER) return;
      const envelope: Envelope = {
        source: 'beyondv',
        type: 'wire',
        dir: sendDirection,
        iv: bytesToBase64Url(env, iv),
        data: bytesToBase64Url(env, encrypted),
      };
      env.post(envelope, env.origin);
    }).catch(() => undefined);
  };

  const send = (message: WireMessage) => {
    if (!valid(message) || message.kind !== sendKind) return;
    queueSend(message);
  };

  const drain = async () => {
    if (draining) return;
    draining = true;
    try {
      while (queuedIncoming.length) {
        const envelope = queuedIncoming.shift()!;
        try {
          const cryptoKey = await key;
          const iv = base64UrlToBytes(env, envelope.iv, 64);
          const encrypted = base64UrlToBytes(env, envelope.data, MAX_CIPHER_BASE64);
          if (iv.length !== 12 || encrypted.length > MAX_CIPHER) continue;
          const aad = exactBuffer(env.encode(AAD_PREFIX + receiveDirection));
          const plain = await env.decrypt(
            { name: 'AES-GCM', iv: exactBuffer(iv), additionalData: aad },
            cryptoKey,
            exactBuffer(encrypted),
          );
          const decoded = env.parse(env.decode(plain)) as { sequence?: unknown; message?: unknown };
          if (!Number.isSafeInteger(decoded.sequence) ||
              (decoded.sequence as number) <= receiveSequence ||
              !valid(decoded.message) ||
              decoded.message.kind !== receiveKind) continue;
          receiveSequence = decoded.sequence as number;
          undelivered.push(decoded.message);
          while (undelivered.length > MAX_QUEUE) undelivered.shift();
          deliver();
        } catch {
          // A forged, replayed, or malformed envelope is ignored.
        }
      }
    } finally {
      draining = false;
      if (queuedIncoming.length) void drain();
    }
  };

  const receive = (event: MessageEvent) => {
    const source = env.messageSource ? env.messageSource.call(event) : event.source;
    if (source !== window) return;
    const raw = env.messageData ? env.messageData.call(event) : event.data;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
    const value = raw as Partial<Envelope>;
    if (value.source !== 'beyondv' || value.type !== 'wire' ||
        value.dir !== receiveDirection ||
        typeof value.iv !== 'string' || value.iv.length > 64 ||
        typeof value.data !== 'string' || value.data.length > MAX_CIPHER_BASE64) return;
    if (queuedIncoming.length >= MAX_QUEUE) queuedIncoming.shift();
    queuedIncoming.push(value as Envelope);
    void drain();
  };
  env.add('message', receive as EventListener);

  return {
    send,
    onMessage(next) {
      handler = next;
      deliver();
    },
  };
}

export function createBridgeWire(): ReaderWire {
  const env = captureEnvironment();
  const keyHex = randomHex(env, 32);
  const key = importAesKey(env, keyHex);
  const wire = createMessageLayer(env, 'toReader', 'toBridge', key);
  let established = false;
  const onReady = (event: Event) => {
    if (established) return;
    env.stop.call(event);
    established = true;
    env.remove(READY_EVENT, onReady);
    env.dispatch(new env.CustomEvent(KEY_EVENT, { detail: keyHex }));
  };
  env.add(READY_EVENT, onReady);
  // Runs synchronously at document_start. If the reader was already loaded,
  // it answers READY synchronously; otherwise it will answer when it loads.
  env.dispatch(new env.CustomEvent(HELLO_EVENT));
  return wire;
}

export function createReaderWire(): ReaderWire {
  const env = captureEnvironment();
  let resolveKey!: (key: CryptoKey) => void;
  const key = new Promise<CryptoKey>(resolve => {
    resolveKey = resolve;
  });
  const wire = createMessageLayer(env, 'toBridge', 'toReader', key);
  let established = false;
  const onKey = (event: Event) => {
    if (established) return;
    env.stop.call(event);
    const value = env.customDetail ? env.customDetail.call(event) : (event as CustomEvent).detail;
    if (typeof value !== 'string' || !/^[0-9a-f]{64}$/.test(value)) return;
    established = true;
    env.remove(HELLO_EVENT, onHello);
    env.remove(KEY_EVENT, onKey);
    void importAesKey(env, value).then(resolveKey, () => undefined);
  };
  const onHello = (event: Event) => {
    if (established) return;
    env.stop.call(event);
    env.dispatch(new env.CustomEvent(READY_EVENT));
  };
  env.add(KEY_EVENT, onKey);
  env.add(HELLO_EVENT, onHello);
  env.dispatch(new env.CustomEvent(READY_EVENT));
  return wire;
}
