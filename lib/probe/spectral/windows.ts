/**
 * Analysis windows and analytic / numeric derivatives used by reassignment.
 *
 * Novel pairing: Hermite/Gaussian tapers (analytic derivatives, optimal TF
 * concentration) for instantaneous-frequency estimation, plus DPSS/Slepian
 * tapers for multitaper PSD.
 */

import { getFftPlan } from "./fft";

export type WindowKind = "hann" | "kaiser" | "gaussian" | "hermite" | "dpss";

export interface WindowPair {
  window: Float64Array;
  /** dh/dn in samples (discrete derivative). */
  derivative: Float64Array;
  /** n * h[n], centered, for group-delay reassignment. */
  timeWeighted: Float64Array;
  energy: number;
  coherentGain: number;
}

export function hannWindow(n: number): Float64Array {
  const w = new Float64Array(n);
  if (n === 1) {
    w[0] = 1;
    return w;
  }
  for (let i = 0; i < n; i++) w[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));
  return w;
}

/** Kaiser window with shape parameter beta. */
export function kaiserWindow(n: number, beta: number): Float64Array {
  const w = new Float64Array(n);
  const denom = besselI0(beta);
  const m = (n - 1) / 2;
  for (let i = 0; i < n; i++) {
    const r = (i - m) / m;
    w[i] = besselI0(beta * Math.sqrt(Math.max(0, 1 - r * r))) / denom;
  }
  return w;
}

/**
 * Gaussian window with sigma in samples. Default sigma = N / 10 so the
 * tails are ~e^{-12.5} at the edges of a centered window.
 */
export function gaussianWindow(n: number, sigma = n / 10): Float64Array {
  const w = new Float64Array(n);
  const mid = (n - 1) / 2;
  const inv = 1 / (2 * sigma * sigma);
  for (let i = 0; i < n; i++) {
    const t = i - mid;
    w[i] = Math.exp(-t * t * inv);
  }
  return w;
}

/** Discrete Hermite function of order `order` (0 = Gaussian). */
export function hermiteWindow(n: number, order: number, sigma = n / 10): Float64Array {
  const w = new Float64Array(n);
  const mid = (n - 1) / 2;
  const invSigma = 1 / sigma;
  for (let i = 0; i < n; i++) {
    const x = (i - mid) * invSigma;
    w[i] = hermitePoly(order, x) * Math.exp(-0.5 * x * x);
  }
  normalizeL2(w);
  return w;
}

function hermitePoly(order: number, x: number): number {
  if (order <= 0) return 1;
  if (order === 1) return 2 * x;
  let h0 = 1;
  let h1 = 2 * x;
  for (let k = 2; k <= order; k++) {
    const h2 = 2 * x * h1 - 2 * (k - 1) * h0;
    h0 = h1;
    h1 = h2;
  }
  return h1;
}

/**
 * Discrete prolate spheroidal sequences via FFT-accelerated power iteration
 * on the Slepian convolution operator. `nw` is the time-halfbandwidth product.
 */
export function dpssTapers(n: number, nw: number, count: number, iterations = 28): Float64Array[] {
  const w = nw / n;
  const fftN = n * 2;
  const plan = getFftPlan(fftN);
  const kernel = new Float64Array(fftN);
  kernel[0] = 2 * w;
  for (let k = 1; k < n; k++) {
    const s = Math.sin(2 * Math.PI * w * k) / (Math.PI * k);
    kernel[k] = s;
    kernel[fftN - k] = s;
  }
  const kRe = new Float64Array(fftN);
  const kIm = new Float64Array(fftN);
  plan.forwardReal(kernel, kRe, kIm);

  const tapers: Float64Array[] = [];
  const vRe = new Float64Array(fftN);
  const vIm = new Float64Array(fftN);
  const tRe = new Float64Array(fftN);
  const tIm = new Float64Array(fftN);

  for (let tap = 0; tap < count; tap++) {
    const v = new Float64Array(n);
    if (tap === 0) {
      const seed = hannWindow(n);
      v.set(seed);
    } else {
      for (let i = 0; i < n; i++) v[i] = Math.cos((Math.PI * (tap + 1) * (i + 0.5)) / n);
    }
    normalizeL2(v);

    for (let it = 0; it < iterations; it++) {
      vRe.fill(0);
      vIm.fill(0);
      for (let i = 0; i < n; i++) vRe[i] = v[i];
      plan.forward(vRe, vIm);
      for (let k = 0; k < fftN; k++) {
        const ar = vRe[k];
        const ai = vIm[k];
        tRe[k] = ar * kRe[k] - ai * kIm[k];
        tIm[k] = ar * kIm[k] + ai * kRe[k];
      }
      plan.inverse(tRe, tIm);
      for (let i = 0; i < n; i++) v[i] = tRe[i];
      for (const prev of tapers) gramSchmidt(v, prev);
      normalizeL2(v);
    }
    // Sign convention: make the first sizable sample positive.
    for (let i = 0; i < n; i++) {
      if (Math.abs(v[i]) > 1e-8) {
        if (v[i] < 0) for (let j = 0; j < n; j++) v[j] = -v[j];
        break;
      }
    }
    tapers.push(v);
  }
  return tapers;
}

export function windowPairFrom(window: Float64Array): WindowPair {
  const n = window.length;
  const derivative = new Float64Array(n);
  const timeWeighted = new Float64Array(n);
  const mid = (n - 1) / 2;
  for (let i = 0; i < n; i++) {
    const prev = i === 0 ? window[0] : window[i - 1];
    const next = i === n - 1 ? window[n - 1] : window[i + 1];
    derivative[i] = 0.5 * (next - prev);
    timeWeighted[i] = (i - mid) * window[i];
  }
  return summarize(window, derivative, timeWeighted);
}

/** Gaussian / Hermite-0 pair with analytic derivative h'(t) = -(t/σ²) h(t). */
export function gaussianPair(n: number, sigma = n / 10): WindowPair {
  const window = gaussianWindow(n, sigma);
  const derivative = new Float64Array(n);
  const timeWeighted = new Float64Array(n);
  const mid = (n - 1) / 2;
  const inv = 1 / (sigma * sigma);
  for (let i = 0; i < n; i++) {
    const t = i - mid;
    derivative[i] = -t * inv * window[i];
    timeWeighted[i] = t * window[i];
  }
  return summarize(window, derivative, timeWeighted);
}

export function makeWindowPair(kind: WindowKind, n: number, beta = 8.6): WindowPair {
  switch (kind) {
    case "hann":
      return windowPairFrom(hannWindow(n));
    case "kaiser":
      return windowPairFrom(kaiserWindow(n, beta));
    case "gaussian":
    case "hermite":
      return gaussianPair(n);
    case "dpss":
      return windowPairFrom(dpssTapers(n, 3.5, 1)[0]);
  }
}

function summarize(window: Float64Array, derivative: Float64Array, timeWeighted: Float64Array): WindowPair {
  let energy = 0;
  let coherentGain = 0;
  for (let i = 0; i < window.length; i++) {
    energy += window[i] * window[i];
    coherentGain += window[i];
  }
  return { window, derivative, timeWeighted, energy, coherentGain };
}

function normalizeL2(v: Float64Array): void {
  let e = 0;
  for (let i = 0; i < v.length; i++) e += v[i] * v[i];
  const s = e > 0 ? 1 / Math.sqrt(e) : 1;
  for (let i = 0; i < v.length; i++) v[i] *= s;
}

function gramSchmidt(v: Float64Array, prev: Float64Array): void {
  let dot = 0;
  for (let i = 0; i < v.length; i++) dot += v[i] * prev[i];
  for (let i = 0; i < v.length; i++) v[i] -= dot * prev[i];
}

/** Modified Bessel I0 via series expansion. */
export function besselI0(x: number): number {
  const ax = Math.abs(x);
  if (ax < 3.75) {
    const y = (x / 3.75) * (x / 3.75);
    return (
      1 +
      y *
        (3.5156229 +
          y * (3.0899424 + y * (1.2067492 + y * (0.2659732 + y * (0.0360768 + y * 0.0045813)))))
    );
  }
  const y = 3.75 / ax;
  return (
    (Math.exp(ax) / Math.sqrt(ax)) *
    (0.39894228 +
      y *
        (0.01328592 +
          y *
            (0.00225319 +
              y *
                (-0.00157565 +
                  y * (0.00916281 + y * (-0.02057706 + y * (0.02635537 + y * (-0.01647633 + y * 0.00392377))))))))
  );
}
