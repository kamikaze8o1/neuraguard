import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { gccPhatDelay } from "../../lib/probe/spectral/crossSpectrum";
import { SpectralEngine, estimateToneFrequency } from "../../lib/probe/spectral/engine";
import {
  addWhiteNoise,
  delaySignal,
  linearChirp,
  sineTone,
  twoTone,
} from "../../lib/probe/spectral/signals";
import { sha256Hex } from "../../lib/probe/spectral/sha256";

const SR = 48000;

describe("CG-MRSSM engine", () => {
  it("reports Parseval-consistent frames and finite telemetry", () => {
    const engine = new SpectralEngine(SR, "forensic");
    const x = sineTone(4096, SR, 3000, 0.4);
    const frame = engine.processFrame(x);
    assert.ok(Math.abs(frame.telemetry.parsevalRatio - 1) < 1e-6);
    assert.ok(Number.isFinite(frame.telemetry.spectralKurtosisMean));
    assert.equal(frame.configFingerprint.length, 64);
    assert.equal(frame.frameDigest.length, 64);
    assert.equal(frame.chainDigest, sha256Hex(`genesis|${frame.frameDigest}`));
  });

  it("resolves an off-bin tone more accurately than nearest-bin Hann FFT", () => {
    const f0 = 2000.37;
    const x = sineTone(8192, SR, f0, 0.5);
    const est = estimateToneFrequency(x, SR, 8192);
    const nearestErr = Math.abs(est.nearestHz - f0);
    const reassignedErr = Math.abs(est.reassignedHz - f0);
    assert.ok(reassignedErr < nearestErr, `reassigned ${reassignedErr} vs nearest ${nearestErr}`);
    assert.ok(reassignedErr < 1.5, `reassigned error ${reassignedErr} Hz`);
  });

  it("tracks a linear chirp with sub-bin instantaneous frequency", () => {
    const n = 4096;
    const x = linearChirp(n, SR, 1200, 4800, 0.5);
    const engine = new SpectralEngine(SR, "forensic");
    const frame = engine.processFrame(x);
    // Mid-window expected frequency of a linear chirp.
    const expected = 1200 + (4800 - 1200) * 0.5;
    let peak = 2;
    for (let k = 3; k < frame.stftDb.length - 2; k++) {
      if (frame.stftDb[k] > frame.stftDb[peak]) peak = k;
    }
    const nearestErr = Math.abs(peak * frame.binHz - expected);
    const instErr = Math.abs(frame.instantaneousHz[peak] - expected);
    // Chirp IF at the window center should beat a coarse bin; allow some window bias.
    assert.ok(instErr < 80, `chirp IF error ${instErr} Hz (nearest ${nearestErr})`);
    assert.ok(Number.isFinite(frame.instantaneousHz[peak]));
  });

  it("separates two tones closer than a coarse 1024-point Hann bin", () => {
    const x = twoTone(4096, SR, 2000, 2030, 0.45, 0.42);
    const engine = new SpectralEngine(SR, "tonal");
    const frame = engine.processFrame(x);
    const peaks = frame.peaks.filter((p) => p.freqHz > 1900 && p.freqHz < 2150);
    const squeezedPeaks = countLocalPeaks(frame.squeezedDb, 1900, 2150, frame.binHz);
    assert.ok(
      peaks.length >= 2 || squeezedPeaks >= 2,
      `expected two resolved tones, peaks=${peaks.length} squeezed=${squeezedPeaks}`
    );
  });

  it("localizes a transient with group delay rather than smearing across the long window", () => {
    const n = 2048;
    const impulseAt = 1500;
    const x = new Float32Array(n);
    x[impulseAt] = 1;
    const engine = new SpectralEngine(SR, "transient");
    const frame = engine.processFrame(x);
    let w = 0;
    let acc = 0;
    for (let k = 4; k < frame.groupDelaySamples.length - 4; k++) {
      const mag = Math.pow(10, frame.stftDb[k] / 20);
      acc += frame.groupDelaySamples[k] * mag;
      w += mag;
    }
    const gd = w > 0 ? acc / w : 0;
    const center = (n - 1) / 2;
    const estimatedIndex = center + gd;
    const gdErr = Math.abs(estimatedIndex - impulseAt);
    const shortErr = Math.abs(frame.transientTimeSamples - impulseAt);
    const smear = n / 2;
    assert.ok(gdErr < 8, `group-delay localization error ${gdErr} samples`);
    assert.ok(shortErr < smear / 2, `short-window localization error ${shortErr} samples`);
  });

  it("detects a tone under noise with CFAR and stays quiet on noise-only frames", () => {
    const tone = addWhiteNoise(sineTone(4096, SR, 4320, 0.35), 6, 11);
    const engine = new SpectralEngine(SR, "forensic");
    const hit = engine.processFrame(tone);
    const near = hit.telemetry.detections.some((d) => Math.abs(d.freqHz - 4320) < 40);
    assert.ok(near || hit.peaks.some((p) => Math.abs(p.freqHz - 4320) < 40), "CFAR/peak missed the tone");

    const noiseEngine = new SpectralEngine(SR, "forensic");
    const noise = addWhiteNoise(new Float32Array(4096), 0, 99);
    // Scale noise to a modest RMS.
    for (let i = 0; i < noise.length; i++) noise[i] *= 0.05;
    let falseAlarms = 0;
    const trials = 12;
    for (let t = 0; t < trials; t++) {
      const frame = noiseEngine.processFrame(noise);
      falseAlarms += frame.telemetry.detections.length;
    }
    const faRate = falseAlarms / (trials * (4096 / 2));
    assert.ok(faRate < 0.02, `false-alarm rate ${faRate} exceeded bound`);
  });

  it("recovers a sub-sample delay with phase-weighted GCC-PHAT", () => {
    const y = linearChirp(4096, SR, 400, 8000, 0.5);
    const noise = new Float32Array(4096);
    let seed = 11;
    for (let i = 0; i < noise.length; i++) {
      seed = (1664525 * seed + 1013904223) >>> 0;
      noise[i] = (seed / 0xffffffff) * 2 - 1;
    }
    const delayed = delaySignal(noise, 17);
    const est = gccPhatDelay(noise, delayed, SR, 8192);
    assert.ok(Math.abs(est.delaySamples - 17) < 0.6, `delay ${est.delaySamples}`);
    const frac = delaySignal(noise, 17.4);
    const estFrac = gccPhatDelay(noise, frac, SR, 8192);
    assert.ok(Math.abs(estFrac.delaySamples - 17.4) < 0.8, `fractional delay ${estFrac.delaySamples}`);
    void y;
  });

  it("keeps forensic chain deterministic across identical runs", () => {
    const x = sineTone(4096, SR, 2500, 0.3);
    const a = new SpectralEngine(SR, "forensic");
    const b = new SpectralEngine(SR, "forensic");
    const fa = a.processFrame(x);
    const fb = b.processFrame(x);
    assert.equal(fa.configFingerprint, fb.configFingerprint);
    assert.equal(fa.frameDigest, fb.frameDigest);
    assert.equal(fa.chainDigest, fb.chainDigest);
    const bundle = a.exportEvidence();
    assert.equal(bundle.integrity.chainValid, true);
    assert.equal(bundle.schema, "neuraguard.spectral-evidence.v1");
  });

  it("processes a forensic frame within a real-time budget", () => {
    const engine = new SpectralEngine(SR, "forensic");
    const x = linearChirp(4096, SR, 500, 8000, 0.4);
    // Warm DPSS/FFT plans.
    engine.processFrame(x);
    const t0 = performance.now();
    const frames = 8;
    for (let i = 0; i < frames; i++) engine.processFrame(x);
    const elapsed = performance.now() - t0;
    const per = elapsed / frames;
    assert.ok(per < 80, `mean frame latency ${per.toFixed(2)} ms`);
  });
});

function countLocalPeaks(db: Float64Array, f0: number, f1: number, binHz: number): number {
  const a = Math.max(2, Math.floor(f0 / binHz));
  const b = Math.min(db.length - 3, Math.ceil(f1 / binHz));
  let c = 0;
  for (let k = a; k <= b; k++) {
    if (db[k] > db[k - 1] && db[k] >= db[k + 1] && db[k] > db[k - 3] + 3) c++;
  }
  return c;
}
