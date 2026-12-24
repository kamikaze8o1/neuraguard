import { db10, finite } from "./math";
import type { CfarDetection, HarmonicComb } from "./types";

export function spectralKurtosis(
  power: Float64Array,
  meanPower: Float64Array,
  meanPower2: Float64Array,
  frames: number,
  out: Float64Array
): { mean: number; peak: number; peakBin: number } {
  const n = power.length;
  let sum = 0;
  let peak = -Infinity;
  let peakBin = 0;
  const denomFrames = Math.max(1, frames);
  for (let k = 0; k < n; k++) {
    const m1 = meanPower[k] / denomFrames;
    const m2 = meanPower2[k] / denomFrames;
    const sk = m1 > 1e-20 ? m2 / (m1 * m1) - 2 : 0;
    const v = finite(sk, 0);
    out[k] = v;
    sum += v;
    if (v > peak) {
      peak = v;
      peakBin = k;
    }
  }
  return { mean: n ? sum / n : 0, peak: finite(peak, 0), peakBin };
}

/**
 * Envelope-spectrum cyclostationary indicator: FFT of the demeaned frame
 * energy sequence. A peak at cycle frequency α flags periodic pulsing / PRF.
 */
export function cyclostationaryIndicator(
  envelope: Float64Array,
  hopHz: number
): { freqHz: number | null; score: number } {
  const n0 = envelope.length;
  if (n0 < 16) return { freqHz: null, score: 0 };
  let n = 1;
  while (n < n0) n <<= 1;
  // Keep it small; envelope history is typically 64–256.
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  let mean = 0;
  for (let i = 0; i < n0; i++) mean += envelope[i];
  mean /= n0;
  for (let i = 0; i < n0; i++) {
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / Math.max(1, n0 - 1)));
    re[i] = (envelope[i] - mean) * w;
  }
  // Direct DFT is fine for n ≤ 256.
  const mag = new Float64Array(n / 2);
  for (let k = 1; k < n / 2; k++) {
    let sr = 0;
    let si = 0;
    for (let t = 0; t < n; t++) {
      const ang = (-2 * Math.PI * k * t) / n;
      sr += re[t] * Math.cos(ang);
      si += re[t] * Math.sin(ang);
    }
    mag[k] = Math.hypot(sr, si);
  }
  let best = 1;
  let bestMag = 0;
  let floor = 0;
  for (let k = 1; k < n / 2; k++) {
    floor += mag[k];
    if (mag[k] > bestMag) {
      bestMag = mag[k];
      best = k;
    }
  }
  floor = floor / Math.max(1, n / 2 - 1);
  const score = floor > 1e-12 ? bestMag / floor : 0;
  const freqHz = (best * hopHz) / n * (n / n0);
  if (score < 4.5) return { freqHz: null, score };
  return { freqHz, score };
}

export function detectHarmonicComb(
  peaks: Array<{ freqHz: number; db: number }>,
  binHz: number
): HarmonicComb | null {
  if (peaks.length < 3) return null;
  const sorted = [...peaks].sort((a, b) => b.db - a.db).slice(0, 12);
  let best: HarmonicComb | null = null;
  for (const p of sorted) {
    const f0 = p.freqHz;
    if (f0 < 40 || f0 > 8000) continue;
    const harmonicsHz: number[] = [];
    for (const q of peaks) {
      const ratio = q.freqHz / f0;
      const nearest = Math.round(ratio);
      if (nearest >= 1 && nearest <= 12 && Math.abs(ratio - nearest) * f0 < Math.max(8, 1.5 * binHz)) {
        harmonicsHz.push(q.freqHz);
      }
    }
    const unique = [...new Set(harmonicsHz.map((h) => Math.round(h)))];
    if (unique.length >= 3 && (!best || unique.length > best.harmonicCount)) {
      best = {
        fundamentalHz: f0,
        harmonicCount: unique.length,
        score: unique.length / 12,
        harmonicsHz: unique.sort((a, b) => a - b),
      };
    }
  }
  return best;
}

export function crestFactor(samples: ArrayLike<number>): number {
  let peak = 0;
  let sumSq = 0;
  const n = samples.length;
  for (let i = 0; i < n; i++) {
    const a = Math.abs(samples[i]);
    if (a > peak) peak = a;
    sumSq += samples[i] * samples[i];
  }
  const rms = Math.sqrt(sumSq / Math.max(1, n));
  return rms > 1e-12 ? peak / rms : 0;
}

export function detectionsToCfar(
  raw: Array<{ bin: number; snrDb: number; thresholdDb: number; powerDb: number }>,
  binHz: number
): CfarDetection[] {
  return raw.slice(0, 24).map((d) => ({
    freqHz: d.bin * binHz,
    bin: d.bin,
    snrDb: d.snrDb,
    thresholdDb: d.thresholdDb,
    powerDb: d.powerDb,
  }));
}

export function meanPhaseCoherence(instantaneousHz: Float64Array, mag: Float64Array): number {
  let w = 0;
  let acc = 0;
  for (let k = 2; k < instantaneousHz.length - 2; k++) {
    const m = mag[k];
    if (m < 1e-8) continue;
    const jitter = Math.abs(instantaneousHz[k] - instantaneousHz[k - 1]);
    const score = 1 / (1 + jitter);
    acc += score * m;
    w += m;
  }
  return w > 0 ? acc / w : 0;
}

export { db10 };
