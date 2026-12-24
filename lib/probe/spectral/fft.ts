/**
 * In-place radix-2 Cooley–Tukey FFT.
 * Forward: X[k] = Σ x[n] exp(-j 2π kn / N)
 * Inverse: x[n] = (1/N) Σ X[k] exp(+j 2π kn / N)
 *
 * Parseval (this convention): Σ |x[n]|² = (1/N) Σ |X[k]|²
 */

import { isPow2 } from "./math";

export class FftPlan {
  readonly n: number;
  private readonly rev: Uint32Array;
  private readonly cos: Float64Array;
  private readonly sin: Float64Array;

  constructor(n: number) {
    if (!isPow2(n) || n < 2) throw new Error(`FFT size must be a power of two >= 2, got ${n}`);
    this.n = n;
    this.rev = new Uint32Array(n);
    const bits = Math.log2(n);
    for (let i = 0; i < n; i++) {
      let x = i;
      let r = 0;
      for (let b = 0; b < bits; b++) {
        r = (r << 1) | (x & 1);
        x >>= 1;
      }
      this.rev[i] = r;
    }
    this.cos = new Float64Array(n / 2);
    this.sin = new Float64Array(n / 2);
    for (let i = 0; i < n / 2; i++) {
      const ang = (-2 * Math.PI * i) / n;
      this.cos[i] = Math.cos(ang);
      this.sin[i] = Math.sin(ang);
    }
  }

  forward(re: Float64Array, im: Float64Array): void {
    this.transform(re, im, false);
  }

  inverse(re: Float64Array, im: Float64Array): void {
    this.transform(re, im, true);
  }

  /** Real-input convenience: fills imag with zeros then transforms. */
  forwardReal(input: ArrayLike<number>, re: Float64Array, im: Float64Array): void {
    const n = this.n;
    for (let i = 0; i < n; i++) {
      re[i] = i < input.length ? input[i] : 0;
      im[i] = 0;
    }
    this.forward(re, im);
  }

  private transform(re: Float64Array, im: Float64Array, inverse: boolean): void {
    const n = this.n;
    if (re.length < n || im.length < n) throw new Error("FFT buffers shorter than plan size");

    for (let i = 0; i < n; i++) {
      const j = this.rev[i];
      if (j > i) {
        const tr = re[i];
        re[i] = re[j];
        re[j] = tr;
        const ti = im[i];
        im[i] = im[j];
        im[j] = ti;
      }
    }

    for (let len = 2; len <= n; len <<= 1) {
      const half = len >> 1;
      const step = n / len;
      for (let i = 0; i < n; i += len) {
        for (let j = 0; j < half; j++) {
          const tw = j * step;
          const c = this.cos[tw];
          const s = inverse ? -this.sin[tw] : this.sin[tw];
          const ur = re[i + j];
          const ui = im[i + j];
          const vr = re[i + j + half] * c - im[i + j + half] * s;
          const vi = re[i + j + half] * s + im[i + j + half] * c;
          re[i + j] = ur + vr;
          im[i + j] = ui + vi;
          re[i + j + half] = ur - vr;
          im[i + j + half] = ui - vi;
        }
      }
    }

    if (inverse) {
      const inv = 1 / n;
      for (let i = 0; i < n; i++) {
        re[i] *= inv;
        im[i] *= inv;
      }
    }
  }
}

const planCache = new Map<number, FftPlan>();

export function getFftPlan(n: number): FftPlan {
  let plan = planCache.get(n);
  if (!plan) {
    plan = new FftPlan(n);
    planCache.set(n, plan);
  }
  return plan;
}

export function fftMagnitude(re: Float64Array, im: Float64Array, mag: Float64Array, bins: number): void {
  for (let k = 0; k < bins; k++) mag[k] = Math.hypot(re[k], im[k]);
}

export function fftPower(re: Float64Array, im: Float64Array, power: Float64Array, bins: number): void {
  for (let k = 0; k < bins; k++) power[k] = re[k] * re[k] + im[k] * im[k];
}
