/**
 * Live microphone adapter. Pulls PCM via AnalyserNode.getFloatTimeDomainData
 * and feeds the CG-MRSSM engine. Falls back to synthetic demo frames when
 * the microphone is unavailable.
 */

import type { AcousticMetrics } from "../acoustic";
import { SpectralEngine } from "./engine";
import { RingBuffer } from "./ringBuffer";
import { type DemoStimulusId } from "./signals";
import type { ForensicEvidenceBundle, SpectralFrameResult, SpectralPresetId } from "./types";

export interface SpectralLiveController {
  stop: () => void;
  getLatest: () => SpectralFrameResult | null;
  getEngine: () => SpectralEngine;
  exportEvidence: () => ForensicEvidenceBundle;
  setPreset: (preset: SpectralPresetId) => void;
}

export async function startSpectralMonitor(opts: {
  preset?: SpectralPresetId;
  demo?: DemoStimulusId | null;
  onFrame?: (frame: SpectralFrameResult) => void;
}): Promise<SpectralLiveController> {
  const preset = opts.preset ?? "forensic";

  if (opts.demo) {
    return startDemoMonitor(opts.demo, preset, opts.onFrame);
  }

  if (typeof window === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    throw new Error("Spectral monitor requires a browser with microphone access, or a demo stimulus.");
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  });
  const audioCtx = new (window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
  const source = audioCtx.createMediaStreamSource(stream);
  const analyser = audioCtx.createAnalyser();
  analyser.fftSize = 4096;
  analyser.smoothingTimeConstant = 0;
  source.connect(analyser);

  let engine = new SpectralEngine(audioCtx.sampleRate, preset);
  const ring = new RingBuffer(engine.config.frameSize * 4);
  const pcm = new Float32Array(analyser.fftSize);
  const frame = new Float32Array(engine.config.frameSize);
  let hopFill = 0;
  let active = true;
  let anim = 0;
  let latest: SpectralFrameResult | null = null;

  const tick = () => {
    if (!active) return;
    analyser.getFloatTimeDomainData(pcm);
    ring.pushBlock(pcm);
    hopFill += pcm.length;
    if (ring.length >= engine.config.frameSize && hopFill >= engine.config.hopSize) {
      hopFill = 0;
      ring.readLatest(engine.config.frameSize, frame);
      latest = engine.processFrame(frame);
      opts.onFrame?.(latest);
    }
    anim = requestAnimationFrame(tick);
  };
  anim = requestAnimationFrame(tick);

  return {
    stop: () => {
      active = false;
      cancelAnimationFrame(anim);
      stream.getTracks().forEach((t) => t.stop());
      audioCtx.close().catch(() => undefined);
    },
    getLatest: () => latest,
    getEngine: () => engine,
    exportEvidence: () => engine.exportEvidence(),
    setPreset: (next) => {
      engine = new SpectralEngine(audioCtx.sampleRate, next);
    },
  };
}

function startDemoMonitor(
  demo: DemoStimulusId,
  preset: SpectralPresetId,
  onFrame?: (frame: SpectralFrameResult) => void
): SpectralLiveController {
  const sampleRate = 48000;
  let engine = new SpectralEngine(sampleRate, preset);
  const hop = engine.config.hopSize;
  const n = engine.config.frameSize;
  let cursor = 0;
  let chirpPhase = 0;
  let active = true;
  let timer: ReturnType<typeof setInterval> | 0 = 0;
  let latest: SpectralFrameResult | null = null;
  const frame = new Float32Array(n);
  const ring = new RingBuffer(n * 2);
  let noiseSeed = 7;
  const nextNoise = () => {
    noiseSeed = (1664525 * noiseSeed + 1013904223) >>> 0;
    return (noiseSeed / 0xffffffff) * 2 - 1;
  };

  const nextSample = (): number => {
    const i = cursor;
    cursor++;
    if (demo === "chirp") {
      const f0 = 800;
      const f1 = 6200;
      const sweep = sampleRate;
      const cycle = i % (sweep * 2);
      const rising = cycle < sweep;
      const t = (rising ? cycle : cycle - sweep) / sampleRate;
      const inst = rising ? f0 + (f1 - f0) * t : f1 - (f1 - f0) * t;
      chirpPhase += (2 * Math.PI * inst) / sampleRate;
      return 0.45 * Math.sin(chirpPhase);
    }
    if (demo === "two-tone") {
      return 0.4 * Math.sin((2 * Math.PI * 2000 * i) / sampleRate) + 0.38 * Math.sin((2 * Math.PI * 2018 * i) / sampleRate);
    }
    if (demo === "impulse-tone") {
      const tone = 0.12 * Math.sin((2 * Math.PI * 3500 * i) / sampleRate);
      return i % 4096 === 1500 ? tone + 0.9 : tone;
    }
    if (demo === "ultrasonic-prf") {
      const period = sampleRate / 1000;
      const inPulse = i % period < period * 0.1;
      return inPulse ? 0.7 * Math.sin((2 * Math.PI * 18500 * i) / sampleRate) : 0;
    }
    // noise-tone: continuous 4320 Hz carrier plus fresh broadband noise.
    return 0.2 * Math.sin((2 * Math.PI * 4320 * i) / sampleRate) + 0.14 * nextNoise();
  };

  for (let i = 0; i < n; i++) ring.push(nextSample());

  const step = () => {
    if (!active) return;
    for (let i = 0; i < hop; i++) ring.push(nextSample());
    ring.readLatest(n, frame);
    latest = engine.processFrame(frame);
    onFrame?.(latest);
  };
  step();
  timer = setInterval(step, Math.max(16, Math.round((hop / sampleRate) * 1000)));

  return {
    stop: () => {
      active = false;
      if (timer) clearInterval(timer);
    },
    getLatest: () => latest,
    getEngine: () => engine,
    exportEvidence: () => engine.exportEvidence(),
    setPreset: (next) => {
      engine = new SpectralEngine(sampleRate, next);
    },
  };
}

/** Map a spectral frame onto the legacy incident-monitor metric shape. */
export function frameToAcousticMetrics(frame: SpectralFrameResult): AcousticMetrics {
  const bins = frame.stftDb.length;
  const binHz = frame.binHz;
  let peakBin = 1;
  for (let k = 2; k < bins; k++) if (frame.stftDb[k] > frame.stftDb[peakBin]) peakBin = k;

  const u0 = Math.max(1, Math.floor(frame.sampleRate > 0 ? 15000 / binHz : 0));
  const u1 = Math.min(bins - 1, Math.floor(24000 / binHz));
  let uPeak = u0;
  let uSum = 0;
  let uCount = 0;
  for (let k = u0; k <= u1; k++) {
    uSum += frame.stftDb[k];
    uCount++;
    if (frame.stftDb[k] > frame.stftDb[uPeak]) uPeak = k;
  }
  const uAvg = uCount ? uSum / uCount : -120;
  const detections = frame.telemetry.detections;
  const ultraHit = detections.some((d) => d.freqHz >= 15000 && d.freqHz <= 24000);

  return {
    sampleRate: frame.sampleRate,
    fftSize: frame.frameSize,
    binResolution: Math.round(binHz * 10) / 10,
    overallRmsDb: Math.round(frame.telemetry.robustFloorDb),
    peakFrequency: Math.round(peakBin * binHz),
    peakDb: Math.round(frame.stftDb[peakBin]),
    ultrasonic: {
      peakFrequency: Math.round(uPeak * binHz),
      peakDb: Math.round(frame.stftDb[uPeak] ?? -120),
      avgPowerDb: Math.round(uAvg),
      isCarrierDetected: ultraHit || ((frame.stftDb[uPeak] ?? -120) - uAvg > 14 && (frame.stftDb[uPeak] ?? -120) > -80),
    },
    rectification: {
      crestFactor: Math.round(frame.telemetry.crestFactor * 10) / 10,
      isHarmonicTrainDetected: Boolean(frame.telemetry.comb && frame.telemetry.comb.harmonicCount >= 3),
      estimatedPrfHz: frame.telemetry.comb?.fundamentalHz ?? frame.telemetry.cyclostationaryHz,
      harmonicPeakCount: frame.telemetry.comb?.harmonicCount ?? 0,
    },
    topPeaks: frame.peaks.slice(0, 5).map((p) => ({
      freq: Math.round(p.instantaneousHz || p.freqHz),
      db: Math.round(p.db),
    })),
  };
}
