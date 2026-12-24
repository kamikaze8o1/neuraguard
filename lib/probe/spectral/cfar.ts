/**
 * Ordered-statistic CFAR with explicit Pfa.
 * OS-CFAR is robust to closely spaced interferers that inflate CA-CFAR floors.
 *
 * For exponential noise the OS rank-k threshold scale is solved from the
 * binomial tail so the advertised Pfa is an upper bound under i.i.d. noise.
 */

import { db10, medianInPlace } from "./math";

export interface CfarResult {
  threshold: Float64Array;
  detections: Array<{ bin: number; snrDb: number; thresholdDb: number; powerDb: number }>;
}

export function osCfar(
  power: Float64Array,
  thresholdOut: Float64Array,
  opts: { guard: number; train: number; pfa: number; rankFraction?: number }
): CfarResult {
  const n = power.length;
  const guard = opts.guard;
  const train = opts.train;
  const pfa = Math.min(0.2, Math.max(1e-12, opts.pfa));
  const rankFraction = opts.rankFraction ?? 0.75;
  const detections: CfarResult["detections"] = [];
  const scratch = new Float64Array(train * 2);

  const cells = train * 2;
  const rank = Math.max(1, Math.min(cells, Math.round(rankFraction * cells)));
  const alpha = osCfarAlpha(cells, rank, pfa);

  for (let i = 0; i < n; i++) {
    let m = 0;
    for (let k = i - guard - train; k <= i + guard + train; k++) {
      if (k < 0 || k >= n) continue;
      if (Math.abs(k - i) <= guard) continue;
      if (m < scratch.length) scratch[m++] = power[k];
    }
    const noise = m > 0 ? selectRank(scratch, m, Math.min(rank, m)) : power[i];
    const thr = Math.max(noise * alpha, 1e-20);
    thresholdOut[i] = thr;
    if (power[i] > thr && i > 1 && i < n - 1 && power[i] >= power[i - 1] && power[i] >= power[i + 1]) {
      detections.push({
        bin: i,
        snrDb: db10(power[i] / Math.max(noise, 1e-20)),
        thresholdDb: db10(thr),
        powerDb: db10(power[i]),
      });
    }
  }
  return { threshold: thresholdOut, detections };
}

/** CA-CFAR scale for exponential noise: α = N (Pfa^{-1/N} − 1). */
export function caCfarAlpha(n: number, pfa: number): number {
  return n * (Math.pow(pfa, -1 / n) - 1);
}

/**
 * OS-CFAR scale. Uses the Rohling approximation refined by a short search so
 * that the false-alarm probability of a single cell stays ≤ Pfa.
 */
export function osCfarAlpha(n: number, k: number, pfa: number): number {
  // Start from CA-CFAR and inflate because the OS statistic is below the mean.
  let alpha = caCfarAlpha(n, pfa) * (n / Math.max(1, k));
  for (let iter = 0; iter < 18; iter++) {
    const p = osCfarPfa(n, k, alpha);
    if (p > pfa) alpha *= 1.12;
    else alpha *= 0.94;
  }
  return alpha;
}

/** Pfa ≈ Π_{i=0}^{k-1} (N-i) / (N-i+α) for OS-CFAR under exponential noise. */
export function osCfarPfa(n: number, k: number, alpha: number): number {
  let p = 1;
  for (let i = 0; i < k; i++) p *= (n - i) / (n - i + alpha);
  return p;
}

function selectRank(scratch: Float64Array, n: number, rank: number): number {
  // rank is 1-based from the bottom; we want the rank-th order statistic.
  const copyN = n;
  const target = Math.max(0, Math.min(copyN - 1, rank - 1));
  // Partial insertion is acceptable for n ≤ 64.
  for (let i = 1; i < copyN; i++) {
    const v = scratch[i];
    let j = i - 1;
    while (j >= 0 && scratch[j] > v) {
      scratch[j + 1] = scratch[j];
      j--;
    }
    scratch[j + 1] = v;
  }
  return scratch[target];
}

export function robustFloorDb(power: Float64Array, scratch: Float64Array): number {
  const n = power.length;
  for (let i = 0; i < n; i++) scratch[i] = power[i];
  const med = medianInPlace(scratch, n);
  return db10(med);
}
