import { createBridgeWire, type ReaderWire } from './reader-wire.ts';

type EventSink = (name: string, payload: string) => void;
type Pending = {
  event: string;
  resolve: (value: unknown) => void;
};

let connected = false;
let wire: ReaderWire | null = null;
let sink: EventSink | null = null;
const queuedEvents: Array<{name: string; payload: string}> = [];
const outbox: Array<{name: string; payload: string}> = [];
const pending = new Map<string, Pending>();

function deliver(name: string, payload: string) {
  if (typeof payload !== 'string' || payload.length > 8_000_000) return;
  let value: unknown;
  try { value = JSON.parse(payload); } catch { return; }
  const reqId = (value as {reqId?: unknown} | null)?.reqId;
  if (typeof reqId !== 'string') {
    if (sink) sink(name, payload);
    else if (queuedEvents.length < 64) queuedEvents.push({name, payload});
    return;
  }
  const waiting = pending.get(reqId);
  if (!waiting || waiting.event !== name) return;
  pending.delete(reqId);
  waiting.resolve(value);
}

export function connectReader() {
  if (connected) return;
  connected = true;
  wire = createBridgeWire();
  wire.onMessage(message => {
    if (message.kind === 'event') deliver(message.name, message.payload);
  });
  for (const item of outbox.splice(0)) wire.send({kind: 'command', ...item});
}

export function onReaderEvent(handler: EventSink) {
  sink = handler;
  for (const item of queuedEvents) handler(item.name, item.payload);
  queuedEvents.length = 0;
}

export function sendReaderCommand(name: string, payload: unknown = {}) {
  const item = {name, payload: JSON.stringify(payload)};
  if (wire) wire.send({kind: 'command', ...item});
  else if (outbox.length < 32) outbox.push(item);
}

export function requestReader<T>(name: string, event: string, payload: Record<string, unknown>, timeout = 5000): Promise<T | null> {
  return new Promise(resolve => {
    const reqId = crypto.randomUUID();
    let settled = false;
    const finish = (value: unknown) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      pending.delete(reqId);
      resolve(value as T | null);
    };
    const timer = window.setTimeout(() => finish(null), timeout);
    pending.set(reqId, {event, resolve: finish});
    sendReaderCommand(name, {...payload, reqId});
  });
}

export async function askReader<T>(name: string, event: string, node: Element | null, payload: Record<string, unknown> = {}, timeout = 1800): Promise<T | null> {
  if (!node) return null;
  const token = crypto.randomUUID().replaceAll('-', '');
  const attribute = 'data-beyondv-' + token;
  node.setAttribute(attribute, '');
  const selector = '[' + attribute + ']';
  try {
    return await requestReader<T>(name, event, {...payload, selector}, timeout);
  } finally {
    node.removeAttribute(attribute);
  }
}
