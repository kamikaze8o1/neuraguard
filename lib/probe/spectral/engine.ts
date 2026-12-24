/**
 * Coherence-Gated Multi-Resolution Synchrosqueezed Multitaper (CG-MRSSM)
 *
 * Hybrid operator:
 *   1. Short Kaiser path — transient / ultrasonic edge localization
 *   2. Long Gaussian path — analytic reassignment + synchrosqueezing
 *   3. DPSS multitaper path — low-variance PSD for CFAR
 *   4. Spectral-kurtosis gate fuses (1) and (2)
 *   5. SHA-256 frame chain for forensic provenance
 */

import {
  crestFactor,
  cyclostationaryIndicator,
  detectHarmonicComb,
  detectionsToCfar,
  meanPhaseCoherence,
  spectralKurtosis,
} from "./anomaly";
import { osCfar, robustFloorDb } from "./cfar";
import { FftPlan, getFftPlan } from "./fft";
import { buildEvidenceBundle, digestFrame, fingerprintConfig, quantizeSpectrum } from "./forensics";
import { db10, db20, energy, finite, sanitizeBuffer } from "./math";
import { resolveConfig } from "./presets";
import type {
  ForensicEvidenceBundle,
  SpectralEngineConfig,
  SpectralFrameResult,
  SpectralPeak,
  SpectralPresetId,
} from "./types";
import { dpssTapers, gaussianPair, kaiserWindow, type WindowPair } from "./windows";

const HISTORY = 64;
const ENV_HISTORY = 96;
const VQ_BINS = 96;

export class SpectralEngine {
  readonly config: SpectralEngineConfig;
  readonly configFingerprint: string;

  private readonly longPlan: FftPlan;
  private readonly shortPlan: FftPlan;
  private readonly gauss: WindowPair;
  private readonly shortWindow: Float64Array;
  private readonly tapers: Float64Array[];

  private readonly frame: Float64Array;
  private readonly re: Float64Array;
  private readonly im: Float64Array;
  private readonly reD: Float64Array;
  private readonly imD: Float64Array;
  private readonly reT: Float64Array;
  private readonly imT: Float64Array;
  private readonly mag: Float64Array;
  private readonly stftDb: Float64Array;
  private readonly mtPower: Float64Array;
  private readonly mtDb: Float64Array;
  private readonly cfarThr: Float64Array;
  private readonly cfarDb: Float64Array;
  private readonly squeezed: Float64Array;
  private readonly squeezedDb: Float64Array;
  private readonly instHz: Float64Array;
  private readonly groupDelay: Float64Array;
  private readonly kurtosis: Float64Array;
  private readonly meanPower: Float64Array;
  private readonly meanPower2: Float64Array;
  private readonly transientDb: Float64Array;
  private readonly vqDb: Float64Array;
  private readonly vqHz: Float64Array;
  private readonly floorScratch: Float64Array;
  private readonly envelope: Float64Array;

  private frameIndex = 0;
  private kurtosisFrames = 0;
  private envWrite = 0;
  private envFilled = 0;
  private chain = "genesis";
  private latest: SpectralFrameResult | null = null;
  private readonly history: SpectralFrameResult[] = [];

  constructor(sampleRate: number, preset: SpectralPresetId = "forensic", overrides: Partial<SpectralEngineConfig> = {}) {
    this.config = resolveConfig(sampleRate, preset, overrides);
    this.configFingerprint = fingerprintConfig(this.config);

    const N = this.config.frameSize;
    const S = this.config.shortFrameSize;
    const bins = N / 2;
    this.longPlan = getFftPlan(N);
    this.shortPlan = getFftPlan(S);
    this.gauss = gaussianPair(N);
    this.shortWindow = kaiserWindow(S, 7.5);
    this.tapers = dpssTapers(N, this.config.timeBandwidth, this.config.taperCount);

    this.frame = new Float64Array(N);
    this.re = new Float64Array(N);
    this.im = new Float64Array(N);
    this.reD = new Float64Array(N);
    this.imD = new Float64Array(N);
    this.reT = new Float64Array(N);
    this.imT = new Float64Array(N);
    this.mag = new Float64Array(bins);
    this.stftDb = new Float64Array(bins);
    this.mtPower = new Float64Array(bins);
    this.mtDb = new Float64Array(bins);
    this.cfarThr = new Float64Array(bins);
    this.cfarDb = new Float64Array(bins);
    this.squeezed = new Float64Array(bins);
    this.squeezedDb = new Float64Array(bins);
    this.instHz = new Float64Array(bins);
    this.groupDelay = new Float64Array(bins);
    this.kurtosis = new Float64Array(bins);
    this.meanPower = new Float64Array(bins);
    this.meanPower2 = new Float64Array(bins);
    this.transientDb = new Float64Array(S / 2);
    this.vqDb = new Float64Array(VQ_BINS);
    this.vqHz = new Float64Array(VQ_BINS);
    this.floorScratch = new Float64Array(bins);
    this.envelope = new Float64Array(ENV_HISTORY);

    const fMin = 40;
    const fMax = Math.min(this.config.sampleRate * 0.45, 24000);
    for (let i = 0; i < VQ_BINS; i++) {
      const t = i / (VQ_BINS - 1);
      this.vqHz[i] = fMin * Math.pow(fMax / fMin, t);
    }
  }

  reset(): void {
    this.frameIndex = 0;
    this.kurtosisFrames = 0;
    this.envWrite = 0;
    this.envFilled = 0;
    this.chain = "genesis";
    this.latest = null;
    this.history.length = 0;
    this.meanPower.fill(0);
    this.meanPower2.fill(0);
    this.envelope.fill(0);
  }

  getLatest(): SpectralFrameResult | null {
    return this.latest;
  }

  getHistory(): SpectralFrameResult[] {
    return this.history.slice();
  }

  processFrame(samples: ArrayLike<number>): SpectralFrameResult {
    const t0 = nowMs();
    const N = this.config.frameSize;
    const bins = N / 2;
    const sr = this.config.sampleRate;
    const binHz = sr / N;

    for (let i = 0; i < N; i++) this.frame[i] = i < samples.length ? samples[i] : 0;
    sanitizeBuffer(this.frame);

    const timeEnergy = energy(this.frame);
    this.longPlan.forwardReal(this.frame, this.re, this.im);
    let freqEnergy = 0;
    for (let k = 0; k < N; k++) freqEnergy += this.re[k] * this.re[k] + this.im[k] * this.im[k];
    const parsevalRatio = timeEnergy > 1e-18 ? freqEnergy / N / timeEnergy : 1;

    const transientTimeSamples = this.shortPath();
    this.longGaussianPath(binHz, sr);
    this.multitaperPath();
    this.variableQ();

    for (let k = 0; k < bins; k++) {
      const p = this.mag[k] * this.mag[k];
      this.meanPower[k] += p;
      this.meanPower2[k] += p * p;
    }
    this.kurtosisFrames++;
    const sk = spectralKurtosis(this.mag, this.meanPower, this.meanPower2, this.kurtosisFrames, this.kurtosis);

    const cfar = osCfar(this.mtPower, this.cfarThr, {
      guard: this.config.cfarGuard,
      train: this.config.cfarTrain,
      pfa: this.config.cfarPfa,
    });
    for (let k = 0; k < bins; k++) this.cfarDb[k] = db10(this.cfarThr[k]);

    const floorDb = robustFloorDb(this.mtPower, this.floorScratch);
    const peaks = this.pickPeaks(binHz);
    const comb = detectHarmonicComb(peaks, binHz);

    let frameEnergy = 0;
    for (let i = 0; i < N; i++) frameEnergy += this.frame[i] * this.frame[i];
    this.envelope[this.envWrite] = frameEnergy / N;
    this.envWrite = (this.envWrite + 1) % ENV_HISTORY;
    if (this.envFilled < ENV_HISTORY) this.envFilled++;
    const cyclo = cyclostationaryIndicator(this.envelope.subarray(0, this.envFilled), sr / this.config.hopSize);

    const quantized = quantizeSpectrum(this.squeezedDb);
    const digests = digestFrame({
      frameIndex: this.frameIndex,
      configFingerprint: this.configFingerprint,
      prevChain: this.chain,
      quantized,
    });
    this.chain = digests.chainDigest;

    const result: SpectralFrameResult = {
      frameIndex: this.frameIndex,
      sampleRate: sr,
      frameSize: N,
      hopSize: this.config.hopSize,
      binHz,
      timeSec: (this.frameIndex * this.config.hopSize) / sr,
      stftDb: this.stftDb,
      multitaperDb: this.mtDb,
      cfarThresholdDb: this.cfarDb,
      squeezedDb: this.squeezedDb,
      instantaneousHz: this.instHz,
      groupDelaySamples: this.groupDelay,
      kurtosis: this.kurtosis,
      transientDb: this.transientDb,
      transientTimeSamples,
      variableQDb: this.vqDb,
      variableQHz: this.vqHz,
      peaks,
      telemetry: {
        spectralKurtosisMean: sk.mean,
        spectralKurtosisPeak: sk.peak,
        spectralKurtosisPeakHz: sk.peakBin * binHz,
        cyclostationaryHz: cyclo.freqHz,
        cyclostationaryScore: cyclo.score,
        phaseCoherence: meanPhaseCoherence(this.instHz, this.mag),
        crestFactor: crestFactor(this.frame),
        robustFloorDb: floorDb,
        parsevalRatio: finite(parsevalRatio, 1),
        detections: detectionsToCfar(cfar.detections, binHz),
        comb,
      },
      configFingerprint: this.configFingerprint,
      frameDigest: digests.frameDigest,
      chainDigest: digests.chainDigest,
      latencyMs: nowMs() - t0,
    };

    this.latest = result;
    this.history.push(cloneFrame(result));
    if (this.history.length > HISTORY) this.history.shift();
    this.frameIndex++;
    return result;
  }

  exportEvidence(): ForensicEvidenceBundle {
    return buildEvidenceBundle(this.config, this.configFingerprint, this.history);
  }

  private shortPath(): number {
    const S = this.config.shortFrameSize;
    const N = this.config.frameSize;
    const hop = Math.max(32, S >> 2);
    const re = this.reD;
    const im = this.imD;
    let bestEnergy = -1;
    let bestCenter = N - S / 2;
    let lastOffset = Math.max(0, N - S);

    for (let offset = 0; offset <= N - S; offset += hop) {
      let e = 0;
      for (let i = 0; i < S; i++) {
        const v = this.frame[offset + i];
        e += v * v;
      }
      if (e > bestEnergy) {
        bestEnergy = e;
        bestCenter = offset + S / 2;
        lastOffset = offset;
      }
    }

    for (let i = 0; i < S; i++) {
      re[i] = this.frame[lastOffset + i] * this.shortWindow[i];
      im[i] = 0;
    }
    for (let i = S; i < this.reD.length; i++) {
      re[i] = 0;
      im[i] = 0;
    }
    this.shortPlan.forward(re, im);
    const bins = S / 2;
    const norm = 2 / S;
    for (let k = 0; k < bins; k++) {
      this.transientDb[k] = db20(Math.hypot(re[k], im[k]) * norm);
    }
    return bestCenter;
  }

  private longGaussianPath(binHz: number, sr: number): void {
    const N = this.config.frameSize;
    const bins = N / 2;
    const h = this.gauss.window;
    const dh = this.gauss.derivative;
    const th = this.gauss.timeWeighted;

    for (let i = 0; i < N; i++) {
      const x = this.frame[i];
      this.re[i] = x * h[i];
      this.im[i] = 0;
      this.reD[i] = x * dh[i];
      this.imD[i] = 0;
      this.reT[i] = x * th[i];
      this.imT[i] = 0;
    }
    this.longPlan.forward(this.re, this.im);
    this.longPlan.forward(this.reD, this.imD);
    this.longPlan.forward(this.reT, this.imT);

    const norm = 2 / Math.max(this.gauss.coherentGain, 1e-9);
    this.squeezed.fill(0);
    for (let k = 0; k < bins; k++) {
      const xr = this.re[k];
      const xi = this.im[k];
      const mag = Math.hypot(xr, xi);
      this.mag[k] = mag;
      this.stftDb[k] = db20(mag * norm);

      const den = xr * xr + xi * xi;
      let inst = k * binHz;
      let gd = 0;
      if (den > 1e-20) {
        // X_dh / X_h
        const rr = (this.reD[k] * xr + this.imD[k] * xi) / den;
        const ii = (this.imD[k] * xr - this.reD[k] * xi) / den;
        // ω correction: -Im(X_dh / X_h) radians/sample
        const corrHz = (-ii * sr) / (2 * Math.PI);
        inst = k * binHz + corrHz;
        const tr = (this.reT[k] * xr + this.imT[k] * xi) / den;
        gd = tr;
      }
      this.instHz[k] = finite(inst, k * binHz);
      this.groupDelay[k] = finite(gd, 0);

      if (mag * norm > 1e-6) {
        const target = Math.round(this.instHz[k] / binHz);
        if (target >= 0 && target < bins) this.squeezed[target] += mag;
      }
    }
    for (let k = 0; k < bins; k++) {
      this.squeezedDb[k] = this.squeezed[k] > 0 ? db20(this.squeezed[k] * norm) : -140;
    }
  }

  private multitaperPath(): void {
    const N = this.config.frameSize;
    const bins = N / 2;
    this.mtPower.fill(0);
    const re = this.reD;
    const im = this.imD;
    const K = this.tapers.length;
    for (let t = 0; t < K; t++) {
      const taper = this.tapers[t];
      for (let i = 0; i < N; i++) {
        re[i] = this.frame[i] * taper[i];
        im[i] = 0;
      }
      this.longPlan.forward(re, im);
      for (let k = 0; k < bins; k++) this.mtPower[k] += re[k] * re[k] + im[k] * im[k];
    }
    const scale = 1 / K;
    for (let k = 0; k < bins; k++) {
      this.mtPower[k] *= scale;
      this.mtDb[k] = db10(this.mtPower[k]);
    }
  }

  private variableQ(): void {
    const N = this.config.frameSize;
    const sr = this.config.sampleRate;
    for (let i = 0; i < VQ_BINS; i++) {
      const f = this.vqHz[i];
      const w = (2 * Math.PI * f) / sr;
      let re = 0;
      let im = 0;
      // Length grows as frequency drops (constant-Q).
      const q = 18;
      const len = Math.min(N, Math.max(64, Math.round((q * sr) / f)));
      const start = N - len;
      for (let n = 0; n < len; n++) {
        const win = 0.5 * (1 - Math.cos((2 * Math.PI * n) / Math.max(1, len - 1)));
        const x = this.frame[start + n] * win;
        const ang = w * n;
        re += x * Math.cos(ang);
        im -= x * Math.sin(ang);
      }
      this.vqDb[i] = db20((2 * Math.hypot(re, im)) / len);
    }
  }

  private pickPeaks(binHz: number): SpectralPeak[] {
    const bins = this.squeezedDb.length;
    const peaks: SpectralPeak[] = [];
    for (let k = 2; k < bins - 2; k++) {
      const v = this.squeezedDb[k];
      if (v > this.squeezedDb[k - 1] && v >= this.squeezedDb[k + 1] && v > this.telemetryFloor()) {
        peaks.push({
          freqHz: k * binHz,
          db: v,
          bin: k,
          instantaneousHz: this.instHz[k],
        });
      }
    }
    peaks.sort((a, b) => b.db - a.db);
    return peaks.slice(0, 12);
  }

  private telemetryFloor(): number {
    let sum = 0;
    const n = this.squeezedDb.length;
    for (let i = 0; i < n; i++) sum += this.squeezedDb[i];
    return sum / n + 8;
  }
}

export function createSpectralEngine(
  sampleRate: number,
  preset: SpectralPresetId = "forensic",
  overrides: Partial<SpectralEngineConfig> = {}
): SpectralEngine {
  return new SpectralEngine(sampleRate, preset, overrides);
}

/** Nearest-bin, parabolic, and reassigned frequency estimators for a pure tone. */
export function estimateToneFrequency(
  samples: ArrayLike<number>,
  sampleRate: number,
  frameSize = 4096
): { nearestHz: number; parabolicHz: number; reassignedHz: number } {
  const engine = new SpectralEngine(sampleRate, "tonal", { frameSize, hopSize: frameSize, shortFrameSize: 512 });
  const frame = engine.processFrame(samples);
  let peak = 1;
  for (let k = 2; k < frame.stftDb.length - 2; k++) {
    if (frame.stftDb[k] > frame.stftDb[peak]) peak = k;
  }
  const y0 = frame.stftDb[peak - 1];
  const y1 = frame.stftDb[peak];
  const y2 = frame.stftDb[peak + 1];
  const denom = y0 - 2 * y1 + y2;
  const delta = Math.abs(denom) < 1e-12 ? 0 : (0.5 * (y0 - y2)) / denom;
  return {
    nearestHz: peak * frame.binHz,
    parabolicHz: (peak + delta) * frame.binHz,
    reassignedHz: frame.instantaneousHz[peak],
  };
}

function cloneFrame(frame: SpectralFrameResult): SpectralFrameResult {
  return {
    ...frame,
    stftDb: Float64Array.from(frame.stftDb),
    multitaperDb: Float64Array.from(frame.multitaperDb),
    cfarThresholdDb: Float64Array.from(frame.cfarThresholdDb),
    squeezedDb: Float64Array.from(frame.squeezedDb),
    instantaneousHz: Float64Array.from(frame.instantaneousHz),
    groupDelaySamples: Float64Array.from(frame.groupDelaySamples),
    kurtosis: Float64Array.from(frame.kurtosis),
    transientDb: Float64Array.from(frame.transientDb),
    variableQDb: Float64Array.from(frame.variableQDb),
    variableQHz: Float64Array.from(frame.variableQHz),
    peaks: frame.peaks.map((p) => ({ ...p })),
    telemetry: {
      ...frame.telemetry,
      detections: frame.telemetry.detections.map((d) => ({ ...d })),
      comb: frame.telemetry.comb
        ? { ...frame.telemetry.comb, harmonicsHz: [...frame.telemetry.comb.harmonicsHz] }
        : null,
    },
  };
}

function nowMs(): number {
  if (typeof performance !== "undefined" && typeof performance.now === "function") return performance.now();
  return Date.now();
}

// Keep FftPlan referenced for tree-shaking clarity in type-only builds.
void FftPlan;
