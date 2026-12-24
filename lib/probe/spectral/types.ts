export type SpectralPresetId = "forensic" | "ultrasonic" | "transient" | "tonal";

export type SpectrogramMode = "standard" | "reassigned" | "synchrosqueezed";

export interface SpectralEngineConfig {
  sampleRate: number;
  /** Long analysis window (power of two). */
  frameSize: number;
  hopSize: number;
  /** Short window for sub-millisecond transients. */
  shortFrameSize: number;
  taperCount: number;
  timeBandwidth: number;
  cfarPfa: number;
  cfarGuard: number;
  cfarTrain: number;
  ultrasonicHz: number;
  preset: SpectralPresetId;
}

export interface SpectralPeak {
  freqHz: number;
  db: number;
  bin: number;
  instantaneousHz: number;
}

export interface CfarDetection {
  freqHz: number;
  bin: number;
  snrDb: number;
  thresholdDb: number;
  powerDb: number;
}

export interface HarmonicComb {
  fundamentalHz: number;
  harmonicCount: number;
  score: number;
  harmonicsHz: number[];
}

export interface AnomalyTelemetry {
  spectralKurtosisMean: number;
  spectralKurtosisPeak: number;
  spectralKurtosisPeakHz: number;
  cyclostationaryHz: number | null;
  cyclostationaryScore: number;
  phaseCoherence: number;
  crestFactor: number;
  robustFloorDb: number;
  parsevalRatio: number;
  detections: CfarDetection[];
  comb: HarmonicComb | null;
}

export interface SpectralFrameResult {
  frameIndex: number;
  sampleRate: number;
  frameSize: number;
  hopSize: number;
  binHz: number;
  timeSec: number;
  /** Standard Hann/Gaussian STFT magnitude in dB, length frameSize/2. */
  stftDb: Float64Array;
  /** Multitaper PSD in dB. */
  multitaperDb: Float64Array;
  /** CFAR threshold curve in dB. */
  cfarThresholdDb: Float64Array;
  /** Synchrosqueezed magnitude in dB. */
  squeezedDb: Float64Array;
  /** Instantaneous frequency per bin (Hz). */
  instantaneousHz: Float64Array;
  /** Reassigned group delay offset in samples. */
  groupDelaySamples: Float64Array;
  /** Spectral kurtosis per bin. */
  kurtosis: Float64Array;
  /** Short-window transient energy envelope (dB), length shortFrameSize/2. */
  transientDb: Float64Array;
  /** Sample index of the strongest short-window energy hop inside the frame. */
  transientTimeSamples: number;
  /** Variable-Q magnitudes (dB). */
  variableQDb: Float64Array;
  variableQHz: Float64Array;
  peaks: SpectralPeak[];
  telemetry: AnomalyTelemetry;
  configFingerprint: string;
  frameDigest: string;
  chainDigest: string;
  latencyMs: number;
}

export interface CrossSpectralResult {
  delaySamples: number;
  delaySeconds: number;
  peakCorrelation: number;
  coherenceMean: number;
  gccPhat: Float64Array;
}

export interface ForensicEvidenceBundle {
  schema: "neuraguard.spectral-evidence.v1";
  generatedAt: string;
  engine: "CG-MRSSM";
  config: SpectralEngineConfig;
  configFingerprint: string;
  chainDigest: string;
  frameCount: number;
  frames: Array<{
    frameIndex: number;
    timeSec: number;
    frameDigest: string;
    chainDigest: string;
    telemetry: AnomalyTelemetry;
    peaks: SpectralPeak[];
    latencyMs: number;
  }>;
  integrity: {
    algorithm: "SHA-256";
    chainValid: boolean;
    bundleDigest: string;
  };
}

export interface SpectralEngineSnapshot {
  latest: SpectralFrameResult | null;
  historyCount: number;
}
