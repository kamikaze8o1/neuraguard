"use client";

import { useMemo, useState } from "react";
import { gccPhatDelay } from "@/lib/probe/spectral/crossSpectrum";
import { broadbandNoise, delaySignal } from "@/lib/probe/spectral/signals";
import { PROPAGATION_SPEEDS } from "@/lib/probe/triangulation";

export function GccPhatPanel() {
  const [delay, setDelay] = useState(17);
  const result = useMemo(() => {
    const a = broadbandNoise(4096, 11, 0.4);
    const b = delaySignal(a, delay);
    return gccPhatDelay(a, b, 48000, 8192);
  }, [delay]);

  const meters = result.delaySeconds * PROPAGATION_SPEEDS.acoustic;

  return (
    <div className="space-y-4 rounded-2xl border border-probe-border bg-probe-surface p-5">
      <h2 className="text-base font-semibold text-probe-ink">Phase-weighted GCC-PHAT delay lab</h2>
      <p className="text-xs text-probe-muted">
        Two synthetic microphone channels share a broadband calibration noise burst. The second channel is
        delayed by a known sample offset. CG-MRSSM estimates that delay with a coherence-weighted phase
        transform; the result converts to an acoustic path-length difference for the TDoA solver.
      </p>
      <label className="flex flex-col gap-2 text-xs text-probe-muted">
        Injected delay: {delay.toFixed(1)} samples
        <input
          type="range"
          min={1}
          max={80}
          step={0.5}
          value={delay}
          onChange={(e) => setDelay(Number(e.target.value))}
        />
      </label>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-probe-border bg-probe-bg p-3">
          <div className="text-[11px] uppercase tracking-wider text-probe-muted">Estimated delay</div>
          <div className="mt-1 font-mono text-xl text-probe-ink">{result.delaySamples.toFixed(2)} samp</div>
        </div>
        <div className="rounded-xl border border-probe-border bg-probe-bg p-3">
          <div className="text-[11px] uppercase tracking-wider text-probe-muted">Path difference</div>
          <div className="mt-1 font-mono text-xl text-probe-ink">{meters.toFixed(3)} m</div>
        </div>
        <div className="rounded-xl border border-probe-border bg-probe-bg p-3">
          <div className="text-[11px] uppercase tracking-wider text-probe-muted">Peak correlation</div>
          <div className="mt-1 font-mono text-xl text-probe-ink">{result.peakCorrelation.toFixed(3)}</div>
        </div>
      </div>
    </div>
  );
}
