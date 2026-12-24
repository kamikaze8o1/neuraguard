import { analyticSignal, envelope, estimateCarrierHz, heterodyne, instantaneousFrequency, lowpass, toFloat32 } from "./dsp";

export function demodulateAm(x: ArrayLike<number>, sampleRate: number, cutoffHz = 3000): Float32Array {
  const env = envelope(x);
  let mean = 0;
  for (let i = 0; i < env.length; i++) mean += env[i];
  mean /= Math.max(1, env.length);
  const ac = new Float64Array(env.length);
  for (let i = 0; i < env.length; i++) ac[i] = env[i] - mean;
  return toFloat32(lowpass(ac, sampleRate, cutoffHz));
}

export function demodulateFm(
  x: ArrayLike<number>,
  sampleRate: number,
  carrierHz?: number,
  cutoffHz = 4000
): Float32Array {
  const fc = carrierHz ?? estimateCarrierHz(x, sampleRate);
  const inst = instantaneousFrequency(x, sampleRate);
  const baseband = new Float64Array(x.length);
  for (let i = 0; i < x.length; i++) baseband[i] = inst[i] - fc;
  const lp = lowpass(baseband, sampleRate, cutoffHz);
  let peak = 1e-9;
  for (let i = 0; i < lp.length; i++) peak = Math.max(peak, Math.abs(lp[i]));
  const out = new Float32Array(lp.length);
  for (let i = 0; i < lp.length; i++) out[i] = lp[i] / peak;
  return out;
}

export function demodulatePm(x: ArrayLike<number>, sampleRate: number, carrierHz?: number): Float32Array {
  const fc = carrierHz ?? estimateCarrierHz(x, sampleRate);
  const { i, q } = analyticSignal(x);
  const out = new Float32Array(x.length);
  const w = (2 * Math.PI * fc) / sampleRate;
  for (let n = 0; n < x.length; n++) {
    const ph = Math.atan2(q[n], i[n]) - w * n;
    out[n] = Math.atan2(Math.sin(ph), Math.cos(ph));
  }
  return out;
}

export function heterodyneToAudible(
  x: ArrayLike<number>,
  sampleRate: number,
  carrierHz: number,
  audibleHz = 1000
): Float32Array {
  const { i, q } = heterodyne(x, sampleRate, carrierHz);
  const lpI = lowpass(i, sampleRate, 4000);
  const lpQ = lowpass(q, sampleRate, 4000);
  const out = new Float32Array(x.length);
  const w = (2 * Math.PI * audibleHz) / sampleRate;
  for (let n = 0; n < x.length; n++) {
    out[n] = lpI[n] * Math.cos(w * n) - lpQ[n] * Math.sin(w * n);
  }
  return out;
}

export function extractCarrier(
  x: ArrayLike<number>,
  sampleRate: number,
  carrierHz: number,
  bandwidthHz = 80
): Float32Array {
  const { i, q } = heterodyne(x, sampleRate, carrierHz);
  const lpI = lowpass(i, sampleRate, bandwidthHz);
  const lpQ = lowpass(q, sampleRate, bandwidthHz);
  const out = new Float32Array(x.length);
  const w = (2 * Math.PI * carrierHz) / sampleRate;
  for (let n = 0; n < x.length; n++) {
    out[n] = 2 * (lpI[n] * Math.cos(w * n) - lpQ[n] * Math.sin(w * n));
  }
  return out;
}
