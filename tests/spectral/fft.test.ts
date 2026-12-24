import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FftPlan } from "../../lib/probe/spectral/fft";

describe("FFT", () => {
  it("conserves energy under Parseval", () => {
    const n = 1024;
    const plan = new FftPlan(n);
    const re = new Float64Array(n);
    const im = new Float64Array(n);
    let seed = 123456789;
    let time = 0;
    for (let i = 0; i < n; i++) {
      seed = (1664525 * seed + 1013904223) >>> 0;
      re[i] = seed / 0xffffffff - 0.5;
      time += re[i] * re[i];
    }
    plan.forward(re, im);
    let freq = 0;
    for (let k = 0; k < n; k++) freq += re[k] * re[k] + im[k] * im[k];
    const ratio = freq / n / time;
    assert.ok(Math.abs(ratio - 1) < 1e-10, `Parseval ratio ${ratio}`);
  });

  it("round-trips a real tone", () => {
    const n = 256;
    const plan = new FftPlan(n);
    const orig = new Float64Array(n);
    const re = new Float64Array(n);
    const im = new Float64Array(n);
    for (let i = 0; i < n; i++) orig[i] = Math.sin((2 * Math.PI * 7 * i) / n);
    re.set(orig);
    plan.forward(re, im);
    plan.inverse(re, im);
    let err = 0;
    for (let i = 0; i < n; i++) err = Math.max(err, Math.abs(re[i] - orig[i]));
    assert.ok(err < 1e-12, `round-trip error ${err}`);
  });
});
