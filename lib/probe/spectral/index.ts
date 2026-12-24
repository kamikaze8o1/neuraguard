export { SpectralEngine, createSpectralEngine, estimateToneFrequency } from "./engine";
export { gccPhatDelay } from "./crossSpectrum";
export { SPECTRAL_PRESETS, resolveConfig } from "./presets";
export { RingBuffer } from "./ringBuffer";
export { getFftPlan, FftPlan } from "./fft";
export { sha256Hex } from "./sha256";
export { fingerprintConfig, buildEvidenceBundle } from "./forensics";
export {
  sineTone,
  twoTone,
  linearChirp,
  impulsePlusTone,
  pulsedTrain,
  addWhiteNoise,
  delaySignal,
  synthesizeDemo,
} from "./signals";
export type { DemoStimulusId } from "./signals";
export type {
  SpectralEngineConfig,
  SpectralFrameResult,
  SpectralPresetId,
  SpectrogramMode,
  ForensicEvidenceBundle,
  CrossSpectralResult,
  SpectralPeak,
  CfarDetection,
} from "./types";
export { osCfarPfa } from "./cfar";
