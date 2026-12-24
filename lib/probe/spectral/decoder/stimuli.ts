export function amSignal(
  n: number,
  sampleRate: number,
  carrierHz: number,
  modHz: number,
  depth = 0.6,
  amp = 0.45
): Float32Array {
  const x = new Float32Array(n);
  const wc = (2 * Math.PI * carrierHz) / sampleRate;
  const wm = (2 * Math.PI * modHz) / sampleRate;
  for (let i = 0; i < n; i++) x[i] = amp * (1 + depth * Math.sin(wm * i)) * Math.cos(wc * i);
  return x;
}

export function fmSignal(
  n: number,
  sampleRate: number,
  carrierHz: number,
  modHz: number,
  deviationHz: number,
  amp = 0.45
): Float32Array {
  const x = new Float32Array(n);
  const beta = deviationHz / Math.max(modHz, 1e-6);
  const wc = (2 * Math.PI * carrierHz) / sampleRate;
  const wm = (2 * Math.PI * modHz) / sampleRate;
  for (let i = 0; i < n; i++) x[i] = amp * Math.cos(wc * i + beta * Math.sin(wm * i));
  return x;
}

export function fskSignal(
  n: number,
  sampleRate: number,
  f0: number,
  f1: number,
  symbolRate: number,
  bits: number[],
  amp = 0.45
): Float32Array {
  const x = new Float32Array(n);
  const sps = Math.max(2, Math.round(sampleRate / symbolRate));
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const bit = bits[Math.min(bits.length - 1, Math.floor(i / sps))] ?? 0;
    const f = bit ? f1 : f0;
    phase += (2 * Math.PI * f) / sampleRate;
    x[i] = amp * Math.sin(phase);
  }
  return x;
}

export function askSignal(
  n: number,
  sampleRate: number,
  carrierHz: number,
  symbolRate: number,
  bits: number[],
  amp = 0.5
): Float32Array {
  const x = new Float32Array(n);
  const sps = Math.max(2, Math.round(sampleRate / symbolRate));
  const w = (2 * Math.PI * carrierHz) / sampleRate;
  for (let i = 0; i < n; i++) {
    const bit = bits[Math.min(bits.length - 1, Math.floor(i / sps))] ?? 0;
    x[i] = (bit ? amp : amp * 0.08) * Math.cos(w * i);
  }
  return x;
}

export function bpskSignal(
  n: number,
  sampleRate: number,
  carrierHz: number,
  symbolRate: number,
  bits: number[],
  amp = 0.45
): Float32Array {
  const x = new Float32Array(n);
  const sps = Math.max(2, Math.round(sampleRate / symbolRate));
  const w = (2 * Math.PI * carrierHz) / sampleRate;
  for (let i = 0; i < n; i++) {
    const bit = bits[Math.min(bits.length - 1, Math.floor(i / sps))] ?? 0;
    x[i] = amp * (bit ? 1 : -1) * Math.cos(w * i);
  }
  return x;
}

const DTMF_LOW = [697, 770, 852, 941];
const DTMF_HIGH = [1209, 1336, 1477, 1633];
const DTMF_MAP: Record<string, [number, number]> = {
  "1": [0, 0],
  "2": [0, 1],
  "3": [0, 2],
  "4": [1, 0],
  "5": [1, 1],
  "6": [1, 2],
  "7": [2, 0],
  "8": [2, 1],
  "9": [2, 2],
  "*": [3, 0],
  "0": [3, 1],
  "#": [3, 2],
};

export function dtmfSignal(sampleRate: number, digits: string, toneMs = 80, gapMs = 40): Float32Array {
  const toneN = Math.round((toneMs / 1000) * sampleRate);
  const gapN = Math.round((gapMs / 1000) * sampleRate);
  const n = digits.length * (toneN + gapN);
  const x = new Float32Array(n);
  let o = 0;
  for (const d of digits) {
    const pair = DTMF_MAP[d];
    if (!pair) {
      o += toneN + gapN;
      continue;
    }
    const fl = DTMF_LOW[pair[0]];
    const fh = DTMF_HIGH[pair[1]];
    for (let i = 0; i < toneN; i++) {
      x[o + i] =
        0.28 * Math.sin((2 * Math.PI * fl * i) / sampleRate) + 0.28 * Math.sin((2 * Math.PI * fh * i) / sampleRate);
    }
    o += toneN + gapN;
  }
  return x;
}

export function ultrasonicBeacon(
  n: number,
  sampleRate: number,
  carrierHz = 18500,
  modHz = 400,
  amp = 0.4
): Float32Array {
  return amSignal(n, sampleRate, carrierHz, modHz, 0.7, amp);
}

export { DTMF_LOW, DTMF_HIGH, DTMF_MAP };
