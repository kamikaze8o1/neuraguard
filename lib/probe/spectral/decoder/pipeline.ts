import { sha256Hex } from "../sha256";
import { classifySignal } from "./classify";
import { decodeAsk, decodeBpsk, decodeDtmf, decodeFsk } from "./digital";
import { demodulateAm, demodulateFm, extractCarrier, heterodyneToAudible } from "./demod";
import { isolateComponent } from "./resynth";
import { correlation, rms, snrDb, toFloat32 } from "./dsp";
import type { DecodeReport, DigitalDecodeResult } from "./types";

export interface DecodeJobResult {
  report: DecodeReport;
  original: Float32Array;
  isolated: Float32Array;
  residual: Float32Array;
  baseband: Float32Array;
  heterodyne: Float32Array;
}

export function decodeSignal(samples: ArrayLike<number>, sampleRate: number): DecodeJobResult {
  const original = toFloat32(samples);
  const classification = classifySignal(original, sampleRate);
  const carrierHz = classification.carrierHz || 1000;
  const isolatedPack = isolateComponent(original, sampleRate, carrierHz, Math.max(80, classification.bandwidthHz || 120));

  let baseband: Float32Array;
  if (classification.kind === "fm" || classification.kind === "fsk") {
    baseband = demodulateFm(original, sampleRate, carrierHz);
  } else if (classification.kind === "ultrasonic" || classification.kind === "am" || classification.kind === "ask") {
    baseband = demodulateAm(original, sampleRate);
  } else {
    baseband = demodulateAm(original, sampleRate, 2000);
  }

  const heterodyne =
    carrierHz > 8000
      ? heterodyneToAudible(original, sampleRate, carrierHz, 1000)
      : extractCarrier(original, sampleRate, carrierHz, 60);

  const digital = decodeDigital(original, sampleRate, classification.kind, carrierHz);
  const residualRms = rms(isolatedPack.residual);
  const report: DecodeReport = {
    sampleRate,
    sampleCount: original.length,
    classification,
    carrierHz,
    snrDb: snrDb(isolatedPack.isolated, isolatedPack.residual) || classification.snrDb,
    provenanceHash: sha256Hex(
      JSON.stringify({
        sampleRate,
        n: original.length,
        kind: classification.kind,
        carrierHz: Number(carrierHz.toFixed(4)),
        digital: digital.bits || digital.dtmfDigits,
      })
    ),
    digital,
  };
  void residualRms;
  void correlation;
  return {
    report,
    original,
    isolated: isolatedPack.isolated,
    residual: isolatedPack.residual,
    baseband,
    heterodyne,
  };
}

function decodeDigital(
  x: Float32Array,
  sampleRate: number,
  kind: string,
  carrierHz: number
): DigitalDecodeResult {
  if (kind === "dtmf") return decodeDtmf(x, sampleRate);
  if (kind === "fsk") return decodeFsk(x, sampleRate, 300);
  if (kind === "ask") return decodeAsk(x, sampleRate, 300);
  if (kind === "bpsk") return decodeBpsk(x, sampleRate, 300, carrierHz);
  const dtmf = decodeDtmf(x, sampleRate);
  if (dtmf.dtmfDigits) return dtmf;
  return {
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
}
