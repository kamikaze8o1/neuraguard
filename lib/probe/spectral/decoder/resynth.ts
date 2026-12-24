import { getFftPlan } from "../fft";
import { hannWindow } from "../windows";
import { nextPow2 } from "../math";
import { extractCarrier } from "./demod";
import { toFloat32 } from "./dsp";
import { correlation, softLimit } from "./dsp";

export function isolateComponent(
  x: ArrayLike<number>,
  sampleRate: number,
  carrierHz: number,
  bandwidthHz = 120
): { isolated: Float32Array; residual: Float32Array } {
  const isolated = extractCarrier(x, sampleRate, carrierHz, bandwidthHz);
  const residual = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) residual[i] = x[i] - isolated[i];
  return { isolated: softLimit(isolated), residual };
}

export function spectralMaskInvert(
  x: ArrayLike<number>,
  sampleRate: number,
  keepHz: number,
  bandwidthHz: number
): Float32Array {
  const n = nextPow2(Math.max(2, x.length));
  const plan = getFftPlan(n);
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < x.length; i++) re[i] = x[i];
  plan.forward(re, im);
  const binHz = sampleRate / n;
  for (let k = 0; k < n; k++) {
    const freq = (k <= n / 2 ? k : n - k) * binHz;
    if (Math.abs(freq - keepHz) > bandwidthHz) {
      re[k] = 0;
      im[k] = 0;
    }
  }
  plan.inverse(re, im);
  return toFloat32(re.subarray(0, x.length));
}

/** Phase-vocoder time stretch that keeps pitch fixed. */
export function timeStretch(x: ArrayLike<number>, sampleRate: number, ratio: number): Float32Array {
  const stretch = Math.max(0.25, Math.min(8, ratio));
  const nFft = 1024;
  const hopA = 256;
  const hopS = Math.max(1, Math.round(hopA * stretch));
  const plan = getFftPlan(nFft);
  const win = hannWindow(nFft);
  const outLen = Math.ceil(x.length * stretch) + nFft;
  const out = new Float64Array(outLen);
  const winSum = new Float64Array(outLen);
  const re = new Float64Array(nFft);
  const im = new Float64Array(nFft);
  const prevPhase = new Float64Array(nFft / 2 + 1);
  const synthPhase = new Float64Array(nFft / 2 + 1);

  let frame = 0;
  for (let pos = 0; pos + nFft < x.length; pos += hopA, frame++) {
    for (let i = 0; i < nFft; i++) {
      re[i] = x[pos + i] * win[i];
      im[i] = 0;
    }
    plan.forward(re, im);
    for (let k = 0; k <= nFft / 2; k++) {
      const mag = Math.hypot(re[k], im[k]);
      const phase = Math.atan2(im[k], re[k]);
      const expected = (2 * Math.PI * hopA * k) / nFft;
      let delta = phase - prevPhase[k] - expected;
      delta -= 2 * Math.PI * Math.round(delta / (2 * Math.PI));
      const trueFreq = expected + delta;
      synthPhase[k] += trueFreq * (hopS / hopA);
      prevPhase[k] = phase;
      re[k] = mag * Math.cos(synthPhase[k]);
      im[k] = mag * Math.sin(synthPhase[k]);
      if (k > 0 && k < nFft / 2) {
        re[nFft - k] = re[k];
        im[nFft - k] = -im[k];
      }
    }
    plan.inverse(re, im);
    const outPos = frame * hopS;
    for (let i = 0; i < nFft; i++) {
      if (outPos + i >= outLen) break;
      out[outPos + i] += re[i] * win[i];
      winSum[outPos + i] += win[i] * win[i];
    }
  }
  const trimmed = new Float32Array(Math.ceil(x.length * stretch));
  for (let i = 0; i < trimmed.length; i++) {
    trimmed[i] = winSum[i] > 1e-8 ? out[i] / winSum[i] : 0;
  }
  void sampleRate;
  return softLimit(trimmed);
}

export function resynthesisFidelity(original: ArrayLike<number>, reconstructed: ArrayLike<number>): number {
  return correlation(original, reconstructed);
}
