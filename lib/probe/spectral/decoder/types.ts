export type ModulationKind =
  | "carrier"
  | "am"
  | "fm"
  | "pm"
  | "ssb"
  | "lfm"
  | "ultrasonic"
  | "impulse"
  | "comb"
  | "fsk"
  | "ask"
  | "bpsk"
  | "dtmf"
  | "unknown";

export interface ModulationEstimate {
  kind: ModulationKind;
  carrierHz: number;
  bandwidthHz: number;
  modulationIndex: number;
  modulationRateHz: number;
  snrDb: number;
  confidence: number;
  notes: string[];
}

export interface DigitalDecodeResult {
  scheme: "fsk" | "ask" | "bpsk" | "dtmf" | "none";
  symbolRateHz: number;
  symbols: number[];
  bits: string;
  hex: string;
  ascii: string;
  dtmfDigits: string;
  confidence: number;
  errorRate: number;
}

export interface DecodeReport {
  sampleRate: number;
  sampleCount: number;
  classification: ModulationEstimate;
  carrierHz: number;
  snrDb: number;
  provenanceHash: string;
  digital: DigitalDecodeResult;
}

export type PlaybackMode = "original" | "isolated" | "baseband" | "heterodyne";
