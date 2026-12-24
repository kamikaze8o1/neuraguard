import type { SpectralEngineConfig, SpectralPresetId } from "./types";

export const SPECTRAL_PRESETS: Record<SpectralPresetId, Omit<SpectralEngineConfig, "sampleRate">> = {
  forensic: {
    frameSize: 4096,
    hopSize: 1024,
    shortFrameSize: 512,
    taperCount: 4,
    timeBandwidth: 3.5,
    cfarPfa: 1e-4,
    cfarGuard: 2,
    cfarTrain: 16,
    ultrasonicHz: 15000,
    preset: "forensic",
  },
  ultrasonic: {
    frameSize: 4096,
    hopSize: 512,
    shortFrameSize: 256,
    taperCount: 5,
    timeBandwidth: 4,
    cfarPfa: 5e-5,
    cfarGuard: 3,
    cfarTrain: 20,
    ultrasonicHz: 15000,
    preset: "ultrasonic",
  },
  transient: {
    frameSize: 2048,
    hopSize: 256,
    shortFrameSize: 256,
    taperCount: 3,
    timeBandwidth: 2.5,
    cfarPfa: 1e-3,
    cfarGuard: 1,
    cfarTrain: 12,
    ultrasonicHz: 15000,
    preset: "transient",
  },
  tonal: {
    frameSize: 8192,
    hopSize: 2048,
    shortFrameSize: 512,
    taperCount: 6,
    timeBandwidth: 4,
    cfarPfa: 1e-5,
    cfarGuard: 4,
    cfarTrain: 24,
    ultrasonicHz: 15000,
    preset: "tonal",
  },
};

export function resolveConfig(
  sampleRate: number,
  preset: SpectralPresetId = "forensic",
  overrides: Partial<SpectralEngineConfig> = {}
): SpectralEngineConfig {
  return {
    ...SPECTRAL_PRESETS[preset],
    ...overrides,
    preset: overrides.preset ?? preset,
    sampleRate,
  };
}
