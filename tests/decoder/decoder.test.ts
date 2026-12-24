import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sineTone } from "../../lib/probe/spectral/signals";
import {
  amSignal,
  askSignal,
  bpskSignal,
  correlation,
  decodeAsk,
  decodeBpsk,
  decodeDtmf,
  decodeFsk,
  decodeSignal,
  demodulateAm,
  demodulateFm,
  dtmfSignal,
  encodeWavPcm16,
  decodeWavPcm,
  fmSignal,
  fskSignal,
  heterodyneToAudible,
  isolateComponent,
  resynthesisFidelity,
  timeStretch,
  ultrasonicBeacon,
} from "../../lib/probe/spectral/decoder";

const SR = 48000;

describe("universal decoder", () => {
  it("demodulates AM with high correlation to the message", () => {
    const n = 8192;
    const x = amSignal(n, SR, 4000, 200, 0.7, 0.5);
    const baseband = demodulateAm(x, SR, 800);
    const truth = new Float32Array(n);
    for (let i = 0; i < n; i++) truth[i] = Math.sin((2 * Math.PI * 200 * i) / SR);
    const skip = 400;
    const corr = correlation(baseband.subarray(skip), truth.subarray(skip));
    assert.ok(corr > 0.9, `AM correlation ${corr}`);
  });

  it("demodulates FM and recovers the modulating tone", () => {
    const n = 8192;
    const x = fmSignal(n, SR, 5000, 150, 400, 0.5);
    const baseband = demodulateFm(x, SR, 5000, 600);
    const truth = new Float32Array(n);
    for (let i = 0; i < n; i++) truth[i] = Math.cos((2 * Math.PI * 150 * i) / SR);
    const corr = Math.abs(correlation(baseband.subarray(500), truth.subarray(500)));
    assert.ok(corr > 0.75, `FM correlation ${corr}`);
  });

  it("heterodynes an ultrasonic beacon into the audible band", () => {
    const n = 8192;
    const x = ultrasonicBeacon(n, SR, 18500, 400, 0.45);
    const audible = heterodyneToAudible(x, SR, 18500, 1000);
    const report = decodeSignal(audible, SR);
    assert.ok(Math.abs(report.report.carrierHz - 1000) < 80, `audible carrier ${report.report.carrierHz}`);
  });

  it("decodes FSK bits", () => {
    const bits = [1, 0, 1, 1, 0, 0, 1, 0, 1, 0, 1, 0, 1, 1, 0, 1];
    const x = fskSignal(bits.length * 160, SR, 1200, 2200, 300, bits);
    const decoded = decodeFsk(x, SR, 300);
    const got = decoded.symbols.slice(0, bits.length);
    let hits = 0;
    for (let i = 0; i < bits.length; i++) if (got[i] === bits[i]) hits++;
    assert.ok(hits / bits.length >= 0.85, `FSK accuracy ${hits / bits.length} bits=${decoded.bits}`);
  });

  it("decodes ASK and BPSK symbols", () => {
    const bits = [1, 0, 1, 0, 1, 1, 0, 0, 1, 0];
    const ask = decodeAsk(askSignal(bits.length * 160, SR, 2000, 300, bits), SR, 300);
    const bpsk = decodeBpsk(bpskSignal(bits.length * 160, SR, 2000, 300, bits), SR, 300, 2000);
    const acc = (got: number[]) => bits.filter((b, i) => got[i] === b).length / bits.length;
    assert.ok(acc(ask.symbols) >= 0.8, `ASK ${ask.bits}`);
    const bpskAcc = Math.max(acc(bpsk.symbols), acc(bpsk.symbols.map((s) => 1 - s)));
    assert.ok(bpskAcc >= 0.8, `BPSK ${bpsk.bits}`);
  });

  it("decodes a DTMF digit string", () => {
    const x = dtmfSignal(SR, "159", 90, 40);
    const decoded = decodeDtmf(x, SR);
    assert.equal(decoded.dtmfDigits, "159");
  });

  it("isolates a carrier and reconstructs with high fidelity", () => {
    const x = sineTone(4096, SR, 2500, 0.4);
    const { isolated } = isolateComponent(x, SR, 2500, 80);
    const fid = resynthesisFidelity(x.subarray(200, 3800), isolated.subarray(200, 3800));
    assert.ok(fid > 0.9, `isolation fidelity ${fid}`);
  });

  it("time-stretches without collapsing to silence", () => {
    const x = sineTone(4096, SR, 1000, 0.4);
    const slow = timeStretch(x, SR, 2);
    assert.ok(slow.length > x.length * 1.6);
    let energy = 0;
    for (let i = 0; i < slow.length; i++) energy += slow[i] * slow[i];
    assert.ok(energy > 1, `stretched energy ${energy}`);
  });

  it("round-trips WAV PCM16", () => {
    const x = sineTone(1024, SR, 440, 0.3);
    const wav = encodeWavPcm16(x, SR);
    const copy = wav.buffer.slice(wav.byteOffset, wav.byteOffset + wav.byteLength);
    const decoded = decodeWavPcm(copy as ArrayBuffer);
    assert.equal(decoded.sampleRate, SR);
    assert.ok(correlation(x, decoded.samples) > 0.999);
  });

  it("classifies a pure carrier", () => {
    const report = decodeSignal(sineTone(8192, SR, 3000, 0.4), SR);
    assert.ok(["carrier", "unknown", "am"].includes(report.report.classification.kind));
    assert.ok(Math.abs(report.report.carrierHz - 3000) < 20);
    assert.equal(report.report.provenanceHash.length, 64);
  });
});
