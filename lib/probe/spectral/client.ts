/** Browser-facing barrel. Keeps Node test imports free of live audio helpers if needed. */
export {
  SpectralEngine,
  createSpectralEngine,
  estimateToneFrequency,
  gccPhatDelay,
  SPECTRAL_PRESETS,
  resolveConfig,
  RingBuffer,
  synthesizeDemo,
  delaySignal,
  linearChirp,
} from "./index";
export { startSpectralMonitor, frameToAcousticMetrics } from "./live";
export type { SpectralLiveController } from "./live";
export type { DemoStimulusId } from "./signals";
export type {
  SpectralEngineConfig,
  SpectralFrameResult,
  SpectralPresetId,
  SpectrogramMode,
  ForensicEvidenceBundle,
  CrossSpectralResult,
} from "./types";
