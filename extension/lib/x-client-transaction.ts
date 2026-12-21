// Transaction-ID generation adapted from x-client-transaction-id 0.3.3
// https://github.com/Lqm1/x-client-transaction-id
// MIT License. Copyright (c) 2025 Lami.

const ON_DEMAND_CHUNK_NAME = 'ondemand.s';
const ON_DEMAND_FILE_HASH_REGEX = /(\d+):\s*["']ondemand\.s["'][\s\S]*?\}\)\[e\]\s*\|\|\s*e\)\s*\+\s*["']\.["']\s*\+\s*\(\{[\s\S]*?\b\1:\s*["']([a-zA-Z0-9_-]+)["']/;
const KEY_BYTE_INDEX_REGEX = /\(\w\[(\d{1,2})\],\s*16\)/g;
const KEYWORD = 'obfiowerehiring';
const ADDITIONAL_RANDOM_NUMBER = 3;
const EPOCH_SECONDS = 1682924400;
const TOTAL_TIME = 4096;
const EPSILON = 0.0000001;
const NEWTON_ITERATIONS = 4;
const SPLINE_SAMPLES = 11;
const SPLINE_STEP = 1 / (SPLINE_SAMPLES - 1);

export type TransactionKeys = {
  keyBytes: number[];
  animationKey: string;
};

export type TransactionShell = {
  verificationKey: string;
  framePaths: string[];
  onDemandHash: string;
};

type CubicInput = [number, number, number, number];

class Cubic {
  private cx: number;
  private bx: number;
  private ax: number;
  private cy: number;
  private by: number;
  private ay: number;
  private startGradient: number;
  private endGradient: number;
  private splineSamples: number[];

  constructor([x1, y1, x2, y2]: CubicInput) {
    this.cx = 3 * x1;
    this.bx = 3 * (x2 - x1) - this.cx;
    this.ax = 1 - this.cx - this.bx;
    this.cy = 3 * y1;
    this.by = 3 * (y2 - y1) - this.cy;
    this.ay = 1 - this.cy - this.by;
    if (x1 > 0) this.startGradient = y1 / x1;
    else if (y1 === 0 && x2 > 0) this.startGradient = y2 / x2;
    else if (y1 === 0 && y2 === 0) this.startGradient = 1;
    else this.startGradient = 0;
    if (x2 < 1) this.endGradient = (y2 - 1) / (x2 - 1);
    else if (y2 === 1 && x1 < 1) this.endGradient = (y1 - 1) / (x1 - 1);
    else if (y2 === 1 && y1 === 1) this.endGradient = 1;
    else this.endGradient = 0;
    this.splineSamples = Array.from({length: SPLINE_SAMPLES}, (_, i) => this.sampleX(i * SPLINE_STEP));
  }

  private sampleX(t: number) { return ((this.ax * t + this.bx) * t + this.cx) * t; }
  private sampleY(t: number) { return ((this.ay * t + this.by) * t + this.cy) * t; }
  private sampleDerivativeX(t: number) { return (3 * this.ax * t + 2 * this.bx) * t + this.cx; }

  private solveCurveX(x: number) {
    let t0 = 0;
    let t1 = 1;
    let t2 = x;
    for (let i = 1; i < SPLINE_SAMPLES; i++) {
      if (x <= this.splineSamples[i]!) {
        t1 = SPLINE_STEP * i;
        t0 = t1 - SPLINE_STEP;
        t2 = t0 + (t1 - t0) * (x - this.splineSamples[i - 1]!) /
          (this.splineSamples[i]! - this.splineSamples[i - 1]!);
        break;
      }
    }
    let x2 = 0;
    for (let i = 0; i < NEWTON_ITERATIONS; i++) {
      x2 = this.sampleX(t2) - x;
      if (Math.abs(x2) < EPSILON) return t2;
      const d2 = this.sampleDerivativeX(t2);
      if (Math.abs(d2) < EPSILON) break;
      t2 -= x2 / d2;
    }
    if (Math.abs(x2) < EPSILON) return t2;
    while (t0 < t1) {
      x2 = this.sampleX(t2);
      if (Math.abs(x2 - x) < EPSILON) return t2;
      if (x > x2) t0 = t2;
      else t1 = t2;
      t2 = (t1 + t0) * 0.5;
    }
    return t2;
  }

  getValue(time: number) {
    if (time < 0) return this.startGradient * time;
    if (time > 1) return 1 + this.endGradient * (time - 1);
    return this.sampleY(this.solveCurveX(time));
  }
}

function interpolate(fromList: number[], toList: number[], f: number) {
  return fromList.map((from, i) => from * (1 - f) + toList[i]! * f);
}

function convertRotationToMatrix(rotation: number) {
  const rad = rotation * Math.PI / 180;
  return [Math.cos(rad), -Math.sin(rad), Math.sin(rad), Math.cos(rad)];
}

function floatToHex(x: number) {
  const integer = Math.floor(x);
  let fraction = x - integer;
  let result = integer > 0 ? integer.toString(16).toUpperCase() : '';
  if (fraction === 0) return result;
  result += '.';
  while (fraction > 0) {
    fraction *= 16;
    const digit = Math.floor(fraction);
    fraction -= digit;
    result += digit.toString(16).toUpperCase();
  }
  return result;
}

function isOdd(num: number) { return num % 2 ? -1 : 0; }

function solve(value: number, minValue: number, maxValue: number, rounding: boolean) {
  const result = value * (maxValue - minValue) / 255 + minValue;
  return rounding ? Math.floor(result) : Math.round(result * 100) / 100;
}

function formatMatrixValue(value: number) {
  if (value === 0) return '0';
  const sign = value < 0 ? '-' : '';
  const [mantissa, exponentText] = Math.abs(value).toExponential(5).split('e');
  const exponent = parseInt(exponentText!, 10);
  const digits = mantissa!.replace('.', '').replace(/0+$/, '') || '0';
  if (exponent < -4 || exponent >= 6) {
    const head = digits.length > 1 ? `${digits[0]}.${digits.slice(1)}` : digits;
    const expSign = exponent < 0 ? '-' : '+';
    const expDigits = String(Math.abs(exponent)).padStart(2, '0');
    return `${sign}${head}e${expSign}${expDigits}`;
  }
  if (exponent >= 0) {
    const intPart = digits.slice(0, exponent + 1).padEnd(exponent + 1, '0');
    const fracPart = digits.slice(exponent + 1);
    return fracPart ? `${sign}${intPart}.${fracPart}` : `${sign}${intPart}`;
  }
  return `${sign}0.${'0'.repeat(-exponent - 1)}${digits}`;
}

function matrixNumbers(value: number) {
  return (formatMatrixValue(value).match(/[\d.-]+/g) ?? []).map(Number);
}

function animationKey(keyBytes: number[], indices: number[], frameRows: number[][]): string {
  const rowIndex = keyBytes[indices[0]!]! % 16;
  const frameRow = frameRows[rowIndex];
  if (!frameRow) throw Error('animation-frame-missing');
  const frameTime = indices.slice(1).reduce((time, index) => time * (keyBytes[index]! % 16), 1);
  const targetTime = Math.round(frameTime / 10) * 10 / TOTAL_TIME;
  const fromColor = frameRow.slice(0, 3);
  const toColor = frameRow.slice(3, 6);
  const toRotation = solve(frameRow[6]!, 60, 360, true);
  const curves = frameRow.slice(7).map((value, index) => solve(value, isOdd(index), 1, false));
  const progress = new Cubic(curves as CubicInput).getValue(targetTime);
  const color = interpolate(fromColor, toColor, progress)
    .map(channel => Math.round(Math.max(0, Math.min(255, channel))).toString(16));
  const rotation = toRotation * progress;
  const matrix = convertRotationToMatrix(rotation).flatMap(matrixNumbers)
    .map(number => {
      const hex = floatToHex(Math.abs(Number(number.toFixed(2)))).toLowerCase();
      return hex.startsWith('.') ? `0${hex}` : hex || '0';
    });
  return [...color, ...matrix, '0', '0'].join('').replace(/[.-]/g, '');
}

function decodeBase64(value: string): number[] {
  const binary = atob(value);
  const bytes: number[] = [];
  for (let i = 0; i < binary.length; i++) bytes.push(binary.charCodeAt(i));
  return bytes;
}

function encodeBase64(bytes: number[]): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!);
  return btoa(binary).replace(/=+$/, '');
}

export function parseTransactionShell(html: string): TransactionShell {
  const document = new DOMParser().parseFromString(html, 'text/html');
  const verificationKey = document.querySelector("[name='twitter-site-verification']")?.getAttribute('content') || '';
  if (!verificationKey) throw Error('site-verification-missing');
  const sources = [...document.querySelectorAll('script')]
    .map(script => script.textContent || '')
    .filter(source => source.includes(ON_DEMAND_CHUNK_NAME));
  sources.push(document.documentElement.outerHTML);
  let onDemandHash = '';
  for (const source of sources) {
    onDemandHash = ON_DEMAND_FILE_HASH_REGEX.exec(source)?.[2] || '';
    if (onDemandHash) break;
  }
  if (!onDemandHash) throw Error('ondemand-hash-missing');
  const framePaths = [...document.querySelectorAll("[id^='loading-x-anim']")]
    .map(frame => frame.querySelector('path:nth-of-type(2)')?.getAttribute('d') || '')
    .filter(Boolean);
  if (framePaths.length !== 4) throw Error('animation-frames-missing');
  return {verificationKey, framePaths, onDemandHash};
}

export function parseOnDemandIndices(source: string): number[] {
  const indices = [...source.matchAll(KEY_BYTE_INDEX_REGEX)].map(match => Number(match[1]));
  if (indices.length < 2) throw Error('ondemand-indices-missing');
  return indices;
}

export function createTransactionKeys(shell: TransactionShell, onDemandSource: string): TransactionKeys {
  const keyBytes = decodeBase64(shell.verificationKey);
  const indices = parseOnDemandIndices(onDemandSource);
  const path = shell.framePaths[keyBytes[5]! % 4]!;
  const frameRows = path.substring(9).split('C')
    .map(segment => (segment.match(/\d+/g) ?? []).map(Number));
  return {keyBytes, animationKey: animationKey(keyBytes, indices, frameRows)};
}

export async function generateTransactionId(
  keys: TransactionKeys,
  method: string,
  path: string,
  timeNow = Math.floor((Date.now() - EPOCH_SECONDS * 1000) / 1000),
  randomByte = Math.floor(Math.random() * 256),
): Promise<string> {
  const data = `${method}!${path}!${timeNow}${KEYWORD}${keys.animationKey}`;
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(data)));
  const bytes = [
    ...keys.keyBytes,
    ...[0, 8, 16, 24].map(shift => (timeNow >> shift) & 255),
    ...hash.slice(0, 16),
    ADDITIONAL_RANDOM_NUMBER,
  ];
  return encodeBase64([randomByte, ...bytes.map(byte => byte ^ randomByte)]);
}

