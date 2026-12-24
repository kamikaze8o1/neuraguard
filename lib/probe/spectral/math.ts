/** Numerical guards and robust statistics for the spectral engine. */

export const EPS = 1e-20;
export const DENORMAL_FLOOR = 1e-30;

export function finite(x: number, fallback = 0): number {
  return Number.isFinite(x) ? x : fallback;
}

export function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

export function db10(power: number): number {
  return 10 * Math.log10(Math.max(power, EPS));
}

export function db20(mag: number): number {
  return 20 * Math.log10(Math.max(mag, EPS));
}

export function nextPow2(n: number): number {
  let p = 1;
  while (p < n) p <<= 1;
  return p;
}

export function isPow2(n: number): boolean {
  return n > 0 && (n & (n - 1)) === 0;
}

/** Flush denormals and non-finite samples in place. */
export function sanitizeBuffer(buf: Float32Array | Float64Array): void {
  for (let i = 0; i < buf.length; i++) {
    const v = buf[i];
    if (!Number.isFinite(v) || Math.abs(v) < DENORMAL_FLOOR) buf[i] = 0;
  }
}

export function energy(buf: ArrayLike<number>): number {
  let e = 0;
  for (let i = 0; i < buf.length; i++) {
    const v = buf[i];
    e += v * v;
  }
  return e;
}

export function medianInPlace(scratch: Float64Array, n: number): number {
  if (n <= 0) return 0;
  // Insertion sort is fine for CFAR training windows (typically 16–64).
  for (let i = 1; i < n; i++) {
    const v = scratch[i];
    let j = i - 1;
    while (j >= 0 && scratch[j] > v) {
      scratch[j + 1] = scratch[j];
      j--;
    }
    scratch[j + 1] = v;
  }
  const mid = n >> 1;
  return n & 1 ? scratch[mid] : 0.5 * (scratch[mid - 1] + scratch[mid]);
}

export function huberWeight(residual: number, k: number): number {
  const a = Math.abs(residual);
  if (a <= k) return 1;
  return k / a;
}

export function wrapPi(phase: number): number {
  let p = phase;
  while (p > Math.PI) p -= 2 * Math.PI;
  while (p < -Math.PI) p += 2 * Math.PI;
  return p;
}

export function parabolicPeak(y0: number, y1: number, y2: number): number {
  const denom = y0 - 2 * y1 + y2;
  if (Math.abs(denom) < 1e-18) return 0;
  return clamp(0.5 * (y0 - y2) / denom, -0.5, 0.5);
}

/** Canonical JSON for deterministic fingerprints (sorted keys, no whitespace). */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(obj).sort()) out[key] = sortValue(obj[key]);
    return out;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    return Number(value.toPrecision(12));
  }
  return value;
}
