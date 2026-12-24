import { envelope, estimateCarrierHz, goertzel, heterodyne, instantaneousFrequency, lowpass } from "./dsp";
import { DTMF_HIGH, DTMF_LOW, DTMF_MAP } from "./stimuli";
import type { DigitalDecodeResult } from "./types";

const EMPTY: DigitalDecodeResult = {
  scheme: "none",
  symbolRateHz: 0,
  symbols: [],
  bits: "",
  hex: "",
  ascii: "",
  dtmfDigits: "",
  confidence: 0,
  errorRate: 1,
};

export function decodeDtmf(x: ArrayLike<number>, sampleRate: number): DigitalDecodeResult {
  const win = Math.round(0.04 * sampleRate);
  const hop = Math.round(0.02 * sampleRate);
  const digits: string[] = [];
  let last = "";
  let hits = 0;
  let frames = 0;
  for (let start = 0; start + win <= x.length; start += hop) {
    const slice = new Float64Array(win);
    for (let i = 0; i < win; i++) slice[i] = x[start + i];
    const low = strongest(slice, sampleRate, DTMF_LOW);
    const high = strongest(slice, sampleRate, DTMF_HIGH);
    frames++;
    if (low.mag < 2 || high.mag < 2) {
      last = "";
      continue;
    }
    const digit = digitFromPair(low.freq, high.freq);
    if (!digit) continue;
    hits++;
    if (digit !== last) {
      digits.push(digit);
      last = digit;
    }
  }
  const dtmfDigits = digits.join("");
  return {
    ...EMPTY,
    scheme: "dtmf",
    dtmfDigits,
    ascii: dtmfDigits,
    confidence: frames ? Math.min(1, hits / Math.max(1, digits.length * 2)) : 0,
    errorRate: dtmfDigits ? 0 : 1,
  };
}

export function decodeFsk(
  x: ArrayLike<number>,
  sampleRate: number,
  symbolRateHz = 300
): DigitalDecodeResult {
  const inst = instantaneousFrequency(x, sampleRate);
  const sps = Math.max(4, Math.round(sampleRate / symbolRateHz));
  const symbols: number[] = [];
  const means: number[] = [];
  for (let start = 0; start + sps <= inst.length; start += sps) {
    let sum = 0;
    for (let i = start + Math.floor(sps * 0.2); i < start + Math.floor(sps * 0.8); i++) sum += inst[i];
    means.push(sum / Math.max(1, Math.floor(sps * 0.6)));
  }
  if (means.length < 2) return { ...EMPTY, scheme: "fsk" };
  const sorted = [...means].sort((a, b) => a - b);
  const lo = sorted[Math.floor(sorted.length * 0.25)];
  const hi = sorted[Math.floor(sorted.length * 0.75)];
  const mid = 0.5 * (lo + hi);
  for (const m of means) symbols.push(m >= mid ? 1 : 0);
  return packBits("fsk", symbols, symbolRateHz, Math.abs(hi - lo) > 40 ? 0.9 : 0.4);
}

export function decodeAsk(
  x: ArrayLike<number>,
  sampleRate: number,
  symbolRateHz = 300
): DigitalDecodeResult {
  const env = envelope(x);
  const sps = Math.max(4, Math.round(sampleRate / symbolRateHz));
  const symbols: number[] = [];
  const means: number[] = [];
  for (let start = 0; start + sps <= env.length; start += sps) {
    let sum = 0;
    for (let i = start + Math.floor(sps * 0.2); i < start + Math.floor(sps * 0.8); i++) sum += env[i];
    means.push(sum / Math.max(1, Math.floor(sps * 0.6)));
  }
  if (!means.length) return { ...EMPTY, scheme: "ask" };
  const sorted = [...means].sort((a, b) => a - b);
  const mid = 0.5 * (sorted[Math.floor(sorted.length * 0.25)] + sorted[Math.floor(sorted.length * 0.75)]);
  for (const m of means) symbols.push(m >= mid ? 1 : 0);
  return packBits("ask", symbols, symbolRateHz, 0.85);
}

export function decodeBpsk(
  x: ArrayLike<number>,
  sampleRate: number,
  symbolRateHz = 300,
  carrierHz?: number
): DigitalDecodeResult {
  const fc = carrierHz ?? estimateCarrierHz(x, sampleRate);
  const { i } = heterodyne(x, sampleRate, fc);
  const lp = lowpass(i, sampleRate, symbolRateHz * 2);
  const sps = Math.max(4, Math.round(sampleRate / symbolRateHz));
  const symbols: number[] = [];
  for (let start = 0; start + sps <= lp.length; start += sps) {
    let sum = 0;
    for (let k = start + Math.floor(sps * 0.2); k < start + Math.floor(sps * 0.8); k++) sum += lp[k];
    symbols.push(sum >= 0 ? 1 : 0);
  }
  return packBits("bpsk", symbols, symbolRateHz, symbols.length ? 0.8 : 0);
}

function packBits(
  scheme: DigitalDecodeResult["scheme"],
  symbols: number[],
  symbolRateHz: number,
  confidence: number
): DigitalDecodeResult {
  const bits = symbols.map((s) => (s ? "1" : "0")).join("");
  let hex = "";
  for (let i = 0; i + 4 <= bits.length; i += 4) hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
  let ascii = "";
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    const code = parseInt(bits.slice(i, i + 8), 2);
    ascii += code >= 32 && code < 127 ? String.fromCharCode(code) : ".";
  }
  return {
    scheme,
    symbolRateHz,
    symbols,
    bits,
    hex,
    ascii,
    dtmfDigits: "",
    confidence,
    errorRate: 1 - confidence,
  };
}

function strongest(x: ArrayLike<number>, sampleRate: number, freqs: number[]): { freq: number; mag: number } {
  let freq = freqs[0];
  let mag = 0;
  for (const f of freqs) {
    const m = goertzel(x, sampleRate, f);
    if (m > mag) {
      mag = m;
      freq = f;
    }
  }
  return { freq, mag };
}

function digitFromPair(low: number, high: number): string | null {
  for (const [digit, pair] of Object.entries(DTMF_MAP)) {
    if (DTMF_LOW[pair[0]] === low && DTMF_HIGH[pair[1]] === high) return digit;
  }
  return null;
}
