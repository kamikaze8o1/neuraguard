import { SpectralEngine } from "../engine";
import { crestFactor } from "../anomaly";
import { correlation, envelope, estimateCarrierHz, instantaneousFrequency, rms } from "./dsp";
import { decodeDtmf } from "./digital";
import type { ModulationEstimate, ModulationKind } from "./types";

export function classifySignal(x: ArrayLike<number>, sampleRate: number): ModulationEstimate {
  const notes: string[] = [];
  const carrierHz = estimateCarrierHz(x, sampleRate);
  const env = envelope(x);
  const inst = instantaneousFrequency(x, sampleRate);
  const envRms = rms(ac(env));
  const instAc = ac(inst);
  const instRms = rms(instAc);
  const envInstCorr = Math.abs(correlation(ac(env), instAc));
  const crest = crestFactor(x);

  const engine = new SpectralEngine(sampleRate, "forensic", {
    frameSize: nearestPow2(Math.min(4096, Math.max(1024, x.length))),
    hopSize: 1024,
    shortFrameSize: 512,
  });
  const frameN = engine.config.frameSize;
  const frame = new Float32Array(frameN);
  for (let i = 0; i < frameN; i++) frame[i] = x[i] ?? 0;
  const spec = engine.processFrame(frame);

  const dtmf = decodeDtmf(x, sampleRate);
  if (dtmf.dtmfDigits.length >= 1 && dtmf.confidence > 0.3) {
    return finish("dtmf", carrierHz, 200, 0, 10, spec, 0.9, ["DTMF tone pair locked"]);
  }

  if (crest > 8) {
    return finish("impulse", carrierHz, sampleRate / 8, 0, 0, spec, 0.8, ["High crest factor"]);
  }

  if (spec.telemetry.comb && spec.telemetry.comb.harmonicCount >= 3) {
    return finish("comb", spec.telemetry.comb.fundamentalHz, 40, 0, spec.telemetry.comb.fundamentalHz, spec, 0.82, [
      "Harmonic comb",
    ]);
  }

  // LFM: instantaneous frequency walks across the buffer.
  const ifStart = median(inst.subarray(Math.floor(inst.length * 0.1), Math.floor(inst.length * 0.2)));
  const ifEnd = median(inst.subarray(Math.floor(inst.length * 0.8), Math.floor(inst.length * 0.9)));
  if (Math.abs(ifEnd - ifStart) > 400 && instRms > 80) {
    return finish("lfm", 0.5 * (ifStart + ifEnd), Math.abs(ifEnd - ifStart), 0, 0, spec, 0.86, [
      `IF walk ${ifStart.toFixed(1)} → ${ifEnd.toFixed(1)} Hz`,
    ]);
  }

  // FSK: IF is bimodal.
  const ifSpread = percentile(inst, 0.9) - percentile(inst, 0.1);
  if (ifSpread > 80 && envRms < 0.08 && instRms > 30) {
    return finish("fsk", carrierHz, ifSpread, 0, 0, spec, 0.78, ["Bimodal instantaneous frequency"]);
  }

  if (carrierHz >= 15000) {
    const kind: ModulationKind = envRms > 0.04 ? "ultrasonic" : "ultrasonic";
    return finish(kind, carrierHz, Math.max(50, envRms * carrierHz), envRms, estimateRate(env, sampleRate), spec, 0.84, [
      "Ultrasonic carrier lock",
    ]);
  }

  if (envRms > 0.05 && envInstCorr < 0.35) {
    const rate = estimateRate(env, sampleRate);
    const depth = envRms / Math.max(rms(env), 1e-6);
    return finish("am", carrierHz, rate * 2, depth, rate, spec, 0.83, ["Envelope modulation"]);
  }

  if (instRms > 15 && envRms < 0.05) {
    const rate = estimateRate(instAc, sampleRate);
    return finish("fm", carrierHz, instRms * 2, instRms / Math.max(rate, 1), rate, spec, 0.8, [
      "Instantaneous-frequency modulation",
    ]);
  }

  if (spec.telemetry.phaseCoherence > 0.05 && envRms < 0.03 && instRms < 12) {
    return finish("carrier", carrierHz, 20, 0, 0, spec, 0.88, ["Stable carrier"]);
  }

  notes.push("No dominant modulation lock");
  return finish("unknown", carrierHz, 0, 0, 0, spec, 0.35, notes);
}

function finish(
  kind: ModulationKind,
  carrierHz: number,
  bandwidthHz: number,
  modulationIndex: number,
  modulationRateHz: number,
  spec: { telemetry: { parsevalRatio: number }; peaks: Array<{ db: number }> },
  confidence: number,
  notes: string[]
): ModulationEstimate {
  const peak = spec.peaks[0]?.db ?? -40;
  return {
    kind,
    carrierHz,
    bandwidthHz,
    modulationIndex,
    modulationRateHz,
    snrDb: peak + 60,
    confidence,
    notes,
  };
}

function ac(x: ArrayLike<number>): Float64Array {
  let mean = 0;
  for (let i = 0; i < x.length; i++) mean += x[i];
  mean /= Math.max(1, x.length);
  const out = new Float64Array(x.length);
  for (let i = 0; i < x.length; i++) out[i] = x[i] - mean;
  return out;
}

function median(x: ArrayLike<number>): number {
  const a = Array.from(x).sort((p, q) => p - q);
  return a[Math.floor(a.length / 2)] ?? 0;
}

function percentile(x: ArrayLike<number>, p: number): number {
  const a = Array.from(x).sort((u, v) => u - v);
  return a[Math.min(a.length - 1, Math.max(0, Math.floor(p * (a.length - 1))))] ?? 0;
}

function estimateRate(x: ArrayLike<number>, sampleRate: number): number {
  let bestLag = 0;
  let best = 0;
  const maxLag = Math.min(Math.floor(x.length / 3), Math.floor(sampleRate / 20));
  const minLag = Math.max(2, Math.floor(sampleRate / 4000));
  let energy = 0;
  for (let i = 0; i < x.length; i++) energy += x[i] * x[i];
  if (energy < 1e-12) return 0;
  for (let lag = minLag; lag < maxLag; lag++) {
    let sum = 0;
    for (let i = 0; i < x.length - lag; i++) sum += x[i] * x[i + lag];
    if (sum > best) {
      best = sum;
      bestLag = lag;
    }
  }
  return bestLag > 0 ? sampleRate / bestLag : 0;
}

function nearestPow2(n: number): number {
  let p = 1;
  while (p < n) p <<= 1;
  return p;
}
