import { canonicalJson } from "./math";
import { sha256Hex } from "./sha256";
import type { ForensicEvidenceBundle, SpectralEngineConfig, SpectralFrameResult } from "./types";

export function fingerprintConfig(config: SpectralEngineConfig): string {
  return sha256Hex(canonicalJson(config));
}

export function digestFrame(input: {
  frameIndex: number;
  configFingerprint: string;
  prevChain: string;
  quantized: Uint8Array;
}): { frameDigest: string; chainDigest: string } {
  const header = `${input.frameIndex}|${input.configFingerprint}|${input.prevChain}`;
  const frameDigest = sha256Hex(
    concatBytes(new TextEncoder().encode(header), input.quantized)
  );
  const chainDigest = sha256Hex(`${input.prevChain}|${frameDigest}`);
  return { frameDigest, chainDigest };
}

export function quantizeSpectrum(db: Float64Array, bins = 128): Uint8Array {
  const out = new Uint8Array(bins);
  const n = db.length;
  for (let i = 0; i < bins; i++) {
    const idx = Math.min(n - 1, Math.floor((i * n) / bins));
    const v = db[idx];
    const q = Math.max(0, Math.min(255, Math.round(((v + 140) / 140) * 255)));
    out[i] = q;
  }
  return out;
}

export function buildEvidenceBundle(
  config: SpectralEngineConfig,
  configFingerprint: string,
  frames: SpectralFrameResult[]
): ForensicEvidenceBundle {
  const slim = frames.map((f) => ({
    frameIndex: f.frameIndex,
    timeSec: f.timeSec,
    frameDigest: f.frameDigest,
    chainDigest: f.chainDigest,
    telemetry: f.telemetry,
    peaks: f.peaks,
    latencyMs: f.latencyMs,
  }));
  let chainValid = true;
  let prev = "genesis";
  for (const f of frames) {
    const expect = sha256Hex(`${prev}|${f.frameDigest}`);
    if (expect !== f.chainDigest) chainValid = false;
    prev = f.chainDigest;
  }
  const chainDigest = frames.length ? frames[frames.length - 1].chainDigest : "genesis";
  const body = {
    schema: "neuraguard.spectral-evidence.v1" as const,
    generatedAt: new Date().toISOString(),
    engine: "CG-MRSSM" as const,
    config,
    configFingerprint,
    chainDigest,
    frameCount: frames.length,
    frames: slim,
    integrity: {
      algorithm: "SHA-256" as const,
      chainValid,
      bundleDigest: "",
    },
  };
  const bundleDigest = sha256Hex(canonicalJson({ ...body, generatedAt: "canonical" }));
  body.integrity.bundleDigest = bundleDigest;
  return body;
}

function concatBytes(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}
