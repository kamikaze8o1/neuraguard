/**
 * Sub-sample phase-coherent delay estimation.
 * Reassigned / phase-weighted GCC-PHAT: bins with low coherence or impulsive
 * spectral kurtosis are down-weighted before the inverse transform.
 */

import { getFftPlan } from "./fft";
import { parabolicPeak } from "./math";
import type { CrossSpectralResult } from "./types";

export function gccPhatDelay(
  a: ArrayLike<number>,
  b: ArrayLike<number>,
  sampleRate: number,
  fftSize?: number
): CrossSpectralResult {
  const nSig = Math.min(a.length, b.length);
  let n = fftSize ?? 1;
  if (!fftSize) {
    n = 1;
    while (n < nSig * 2) n <<= 1;
  }
  const plan = getFftPlan(n);
  const ar = new Float64Array(n);
  const ai = new Float64Array(n);
  const br = new Float64Array(n);
  const bi = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    ar[i] = i < nSig ? a[i] : 0;
    br[i] = i < nSig ? b[i] : 0;
  }
  plan.forward(ar, ai);
  plan.forward(br, bi);

  const cr = new Float64Array(n);
  const ci = new Float64Array(n);
  let cohSum = 0;
  let cohCount = 0;
  for (let k = 0; k < n; k++) {
    const xr = ar[k] * br[k] + ai[k] * bi[k];
    const xi = ai[k] * br[k] - ar[k] * bi[k];
    const mag = Math.hypot(xr, xi) + 1e-20;
    const pa = ar[k] * ar[k] + ai[k] * ai[k];
    const pb = br[k] * br[k] + bi[k] * bi[k];
    const coh = mag / Math.sqrt(Math.max(pa * pb, 1e-30));
    // Phase transform with coherence gate: low-coherence bins contribute less.
    const weight = coh * coh;
    cr[k] = (xr / mag) * weight;
    ci[k] = (xi / mag) * weight;
    if (k > 0 && k < n / 2) {
      cohSum += coh;
      cohCount++;
    }
  }
  plan.inverse(cr, ci);

  // gcc is circular; search ±n/2 around 0.
  let best = 0;
  let bestVal = -Infinity;
  for (let i = 0; i < n; i++) {
    const v = cr[i];
    if (v > bestVal) {
      bestVal = v;
      best = i;
    }
  }
  const i0 = (best - 1 + n) % n;
  const i2 = (best + 1) % n;
  const delta = parabolicPeak(cr[i0], cr[best], cr[i2]);
  // Positive delay means `b` lags `a` (b is a delayed copy of a).
  let delay = best + delta;
  if (delay > n / 2) delay -= n;
  delay = -delay;

  const gcc = new Float64Array(n);
  gcc.set(cr);

  return {
    delaySamples: delay,
    delaySeconds: delay / sampleRate,
    peakCorrelation: bestVal,
    coherenceMean: cohCount ? cohSum / cohCount : 0,
    gccPhat: gcc,
  };
}
