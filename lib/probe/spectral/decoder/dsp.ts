import { getFftPlan } from "../fft";
import { nextPow2, wrapPi } from "../math";

export function padPow2(x: ArrayLike<number>): { re: Float64Array; im: Float64Array; n: number; length: number } {
  const length = x.length;
  const n = nextPow2(Math.max(2, length));
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < length; i++) re[i] = x[i];
  return { re, im, n, length };
}

/** Analytic signal via FFT Hilbert transform. */
export function analyticSignal(x: ArrayLike<number>): { i: Float64Array; q: Float64Array } {
  const { re, im, n, length } = padPow2(x);
  const plan = getFftPlan(n);
  plan.forward(re, im);
  re[0] = re[0];
  im[0] = im[0];
  if (n % 2 === 0) {
    // Nyquist stays
  }
  for (let k = 1; k < n / 2; k++) {
    re[k] *= 2;
    im[k] *= 2;
  }
  for (let k = Math.floor(n / 2) + 1; k < n; k++) {
    re[k] = 0;
    im[k] = 0;
  }
  plan.inverse(re, im);
  return { i: re.subarray(0, length), q: im.subarray(0, length) };
}

export function instantaneousFrequency(x: ArrayLike<number>, sampleRate: number): Float64Array {
  const { i, q } = analyticSignal(x);
  const out = new Float64Array(x.length);
  let prev = Math.atan2(q[0], i[0]);
  for (let n = 1; n < x.length; n++) {
    const ph = Math.atan2(q[n], i[n]);
    const d = wrapPi(ph - prev);
    out[n] = (d * sampleRate) / (2 * Math.PI);
    prev = ph;
  }
  out[0] = out[1] ?? 0;
  return out;
}

export function envelope(x: ArrayLike<number>): Float64Array {
  const { i, q } = analyticSignal(x);
  const out = new Float64Array(x.length);
  for (let n = 0; n < x.length; n++) out[n] = Math.hypot(i[n], q[n]);
  return out;
}

export function heterodyne(
  x: ArrayLike<number>,
  sampleRate: number,
  carrierHz: number
): { i: Float64Array; q: Float64Array } {
  const i = new Float64Array(x.length);
  const q = new Float64Array(x.length);
  const w = (2 * Math.PI * carrierHz) / sampleRate;
  for (let n = 0; n < x.length; n++) {
    const c = Math.cos(w * n);
    const s = Math.sin(w * n);
    i[n] = x[n] * c;
    q[n] = -x[n] * s;
  }
  return { i, q };
}

/** One-pole lowpass, used after mixing. */
export function lowpass(x: ArrayLike<number>, sampleRate: number, cutoffHz: number): Float64Array {
  const out = new Float64Array(x.length);
  const rc = 1 / (2 * Math.PI * Math.max(1, cutoffHz));
  const dt = 1 / sampleRate;
  const a = dt / (rc + dt);
  let y = x[0] ?? 0;
  for (let n = 0; n < x.length; n++) {
    y += a * (x[n] - y);
    out[n] = y;
  }
  return out;
}

export function highpass(x: ArrayLike<number>, sampleRate: number, cutoffHz: number): Float64Array {
  const lp = lowpass(x, sampleRate, cutoffHz);
  const out = new Float64Array(x.length);
  for (let n = 0; n < x.length; n++) out[n] = x[n] - lp[n];
  return out;
}

export function rms(x: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < x.length; i++) s += x[i] * x[i];
  return Math.sqrt(s / Math.max(1, x.length));
}

export function correlation(a: ArrayLike<number>, b: ArrayLike<number>): number {
  const n = Math.min(a.length, b.length);
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < n; i++) {
    ma += a[i];
    mb += b[i];
  }
  ma /= n;
  mb /= n;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i++) {
    const xa = a[i] - ma;
    const xb = b[i] - mb;
    num += xa * xb;
    da += xa * xa;
    db += xb * xb;
  }
  const den = Math.sqrt(da * db);
  return den > 1e-18 ? num / den : 0;
}

export function snrDb(signal: ArrayLike<number>, residual: ArrayLike<number>): number {
  const ps = rms(signal) ** 2;
  const pn = rms(residual) ** 2;
  return 10 * Math.log10((ps + 1e-20) / (pn + 1e-20));
}

export function softLimit(x: ArrayLike<number>, ceiling = 0.89): Float32Array {
  const out = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) {
    const v = x[i];
    out[i] = Math.tanh(v / ceiling) * ceiling;
  }
  return out;
}

export function goertzel(x: ArrayLike<number>, sampleRate: number, freqHz: number): number {
  const n = x.length;
  const k = Math.round((n * freqHz) / sampleRate);
  const w = (2 * Math.PI * k) / n;
  const coeff = 2 * Math.cos(w);
  let s0 = 0;
  let s1 = 0;
  let s2 = 0;
  for (let i = 0; i < n; i++) {
    s0 = x[i] + coeff * s1 - s2;
    s2 = s1;
    s1 = s0;
  }
  const re = s1 - s2 * Math.cos(w);
  const im = s2 * Math.sin(w);
  return Math.hypot(re, im);
}

export function estimateCarrierHz(x: ArrayLike<number>, sampleRate: number): number {
  const { re, im, n } = padPow2(x);
  const plan = getFftPlan(n);
  plan.forward(re, im);
  let best = 1;
  let bestMag = 0;
  const maxBin = Math.min(n / 2 - 1, Math.floor((0.49 * sampleRate * n) / sampleRate));
  for (let k = 2; k < maxBin; k++) {
    const mag = re[k] * re[k] + im[k] * im[k];
    if (mag > bestMag) {
      bestMag = mag;
      best = k;
    }
  }
  const y0 = Math.hypot(re[best - 1], im[best - 1]);
  const y1 = Math.hypot(re[best], im[best]);
  const y2 = Math.hypot(re[best + 1], im[best + 1]);
  const denom = y0 - 2 * y1 + y2;
  const delta = Math.abs(denom) < 1e-18 ? 0 : (0.5 * (y0 - y2)) / denom;
  return ((best + delta) * sampleRate) / n;
}

export function toFloat32(x: ArrayLike<number>): Float32Array {
  const out = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) out[i] = x[i];
  return out;
}
