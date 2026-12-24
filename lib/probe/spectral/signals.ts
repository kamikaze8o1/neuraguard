/** Deterministic synthetic stimuli for the GUI demo path and unit tests. */

export function sineTone(n: number, sampleRate: number, freqHz: number, amp = 0.5, phase = 0): Float32Array {
  const x = new Float32Array(n);
  const w = (2 * Math.PI * freqHz) / sampleRate;
  for (let i = 0; i < n; i++) x[i] = amp * Math.sin(w * i + phase);
  return x;
}

export function twoTone(
  n: number,
  sampleRate: number,
  f1: number,
  f2: number,
  a1 = 0.4,
  a2 = 0.35
): Float32Array {
  const x = new Float32Array(n);
  const w1 = (2 * Math.PI * f1) / sampleRate;
  const w2 = (2 * Math.PI * f2) / sampleRate;
  for (let i = 0; i < n; i++) x[i] = a1 * Math.sin(w1 * i) + a2 * Math.sin(w2 * i);
  return x;
}

export function linearChirp(
  n: number,
  sampleRate: number,
  f0: number,
  f1: number,
  amp = 0.5
): Float32Array {
  const x = new Float32Array(n);
  const T = n / sampleRate;
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    const phase = 2 * Math.PI * (f0 * t + ((f1 - f0) * t * t) / (2 * T));
    x[i] = amp * Math.sin(phase);
  }
  return x;
}

export function impulsePlusTone(
  n: number,
  sampleRate: number,
  impulseIndex: number,
  toneHz: number,
  impulseAmp = 0.95,
  toneAmp = 0.15
): Float32Array {
  const x = sineTone(n, sampleRate, toneHz, toneAmp);
  if (impulseIndex >= 0 && impulseIndex < n) x[impulseIndex] += impulseAmp;
  return x;
}

export function pulsedTrain(
  n: number,
  sampleRate: number,
  prfHz: number,
  carrierHz: number,
  duty = 0.08
): Float32Array {
  const x = new Float32Array(n);
  const period = sampleRate / prfHz;
  const width = Math.max(1, Math.round(period * duty));
  const w = (2 * Math.PI * carrierHz) / sampleRate;
  for (let i = 0; i < n; i++) {
    const inPulse = i % period < width;
    x[i] = inPulse ? 0.7 * Math.sin(w * i) : 0;
  }
  return x;
}

export function addWhiteNoise(x: Float32Array, snrDb: number, seed = 1): Float32Array {
  const out = new Float32Array(x.length);
  let s = seed >>> 0;
  const rand = () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return (s / 0xffffffff) * 2 - 1;
  };
  let sig = 0;
  for (let i = 0; i < x.length; i++) sig += x[i] * x[i];
  sig = Math.sqrt(sig / x.length) || 1e-6;
  const noiseRms = sig / Math.pow(10, snrDb / 20);
  for (let i = 0; i < x.length; i++) out[i] = x[i] + noiseRms * rand();
  return out;
}

export function delaySignal(x: Float32Array, delaySamples: number): Float32Array {
  const y = new Float32Array(x.length);
  const radius = 8;
  for (let i = 0; i < x.length; i++) {
    const src = i - delaySamples;
    const center = Math.round(src);
    let acc = 0;
    let wsum = 0;
    for (let k = center - radius; k <= center + radius; k++) {
      if (k < 0 || k >= x.length) continue;
      const d = src - k;
      const sinc = Math.abs(d) < 1e-12 ? 1 : Math.sin(Math.PI * d) / (Math.PI * d);
      const hann = 0.5 * (1 + Math.cos((Math.PI * d) / (radius + 1)));
      const w = sinc * hann;
      acc += x[k] * w;
      wsum += w;
    }
    y[i] = wsum !== 0 ? acc / wsum : 0;
  }
  return y;
}

export function broadbandNoise(n: number, seed = 11, amp = 0.4): Float32Array {
  const x = new Float32Array(n);
  let s = seed >>> 0;
  for (let i = 0; i < n; i++) {
    s = (1664525 * s + 1013904223) >>> 0;
    x[i] = amp * ((s / 0xffffffff) * 2 - 1);
  }
  return x;
}

export type DemoStimulusId = "chirp" | "two-tone" | "impulse-tone" | "ultrasonic-prf" | "noise-tone";

export function synthesizeDemo(id: DemoStimulusId, n: number, sampleRate: number): Float32Array {
  switch (id) {
    case "chirp":
      return linearChirp(n, sampleRate, 800, 6200, 0.45);
    case "two-tone":
      return twoTone(n, sampleRate, 2000, 2018, 0.4, 0.38);
    case "impulse-tone":
      return impulsePlusTone(n, sampleRate, Math.floor(n * 0.37), 3500, 0.9, 0.12);
    case "ultrasonic-prf":
      return pulsedTrain(n, sampleRate, 1000, 18500, 0.1);
    case "noise-tone":
      return addWhiteNoise(sineTone(n, sampleRate, 4320, 0.2), 3, 7);
  }
}
