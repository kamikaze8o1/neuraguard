"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  gccPhatDelay,
  startSpectralMonitor,
  type DemoStimulusId,
  type ForensicEvidenceBundle,
  type SpectralFrameResult,
  type SpectralLiveController,
  type SpectralPresetId,
  type SpectrogramMode,
} from "@/lib/probe/spectral/client";
import { broadbandNoise, delaySignal } from "@/lib/probe/spectral/signals";
import { decodeWavPcm } from "@/lib/probe/spectral/decoder";
import {
  amSignal,
  dtmfSignal,
  fmSignal,
  fskSignal,
  ultrasonicBeacon,
} from "@/lib/probe/spectral/decoder/stimuli";
import { SpectralWaterfall, columnFromFrame } from "./SpectralWaterfall";
import { PlaybackDeck } from "./PlaybackDeck";
import clsx from "@/lib/clsx";

const PRESETS: SpectralPresetId[] = ["forensic", "ultrasonic", "transient", "tonal"];
const DEMOS: Array<{ id: DemoStimulusId; label: string }> = [
  { id: "chirp", label: "Linear chirp" },
  { id: "two-tone", label: "Close tones" },
  { id: "impulse-tone", label: "Impulse + tone" },
  { id: "ultrasonic-prf", label: "Ultrasonic PRF" },
  { id: "noise-tone", label: "Tone in noise" },
];

function downloadJson(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function SpectralCommand() {
  const [preset, setPreset] = useState<SpectralPresetId>("forensic");
  const [mode, setMode] = useState<SpectrogramMode>("synchrosqueezed");
  const [demo, setDemo] = useState<DemoStimulusId>("chirp");
  const [running, setRunning] = useState(false);
  const [source, setSource] = useState<"idle" | "demo" | "mic">("idle");
  const [error, setError] = useState<string | null>(null);
  const [frame, setFrame] = useState<SpectralFrameResult | null>(null);
  const [history, setHistory] = useState<Float32Array[]>([]);
  const [gcc, setGcc] = useState<{ delaySamples: number; coherenceMean: number } | null>(null);
  const [decodeSamples, setDecodeSamples] = useState<Float32Array | null>(null);
  const [decodeRate, setDecodeRate] = useState(48000);

  const controllerRef = useRef<SpectralLiveController | null>(null);
  const historyRef = useRef<Float32Array[]>([]);
  const modeRef = useRef(mode);
  modeRef.current = mode;

  const stop = useCallback(() => {
    controllerRef.current?.stop();
    controllerRef.current = null;
    setRunning(false);
    setSource("idle");
  }, []);

  const onFrame = useCallback((next: SpectralFrameResult) => {
    setFrame(next);
    const col = columnFromFrame(next, modeRef.current);
    const hist = historyRef.current;
    hist.push(col);
    if (hist.length > 180) hist.shift();
    historyRef.current = hist;
    setHistory(hist.slice());
  }, []);

  async function start(kind: "demo" | "mic") {
    stop();
    setError(null);
    historyRef.current = [];
    setHistory([]);
    try {
      const ctrl = await startSpectralMonitor({
        preset,
        demo: kind === "demo" ? demo : null,
        onFrame,
      });
      controllerRef.current = ctrl;
      setRunning(true);
      setSource(kind);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to start spectral monitor.");
    }
  }

  useEffect(() => () => stop(), [stop]);

  useEffect(() => {
    if (!running) return;
    void start(source === "mic" ? "mic" : "demo");
    // Restart so a preset change rebuilds the engine with the new fingerprint.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preset]);

  useEffect(() => {
    const a = broadbandNoise(4096, 11, 0.4);
    const b = delaySignal(a, 17);
    const est = gccPhatDelay(a, b, 48000, 8192);
    setGcc({ delaySamples: est.delaySamples, coherenceMean: est.peakCorrelation });
  }, []);

  function exportEvidence() {
    const bundle: ForensicEvidenceBundle | undefined = controllerRef.current?.exportEvidence();
    if (!bundle) return;
    downloadJson(`neuraguard-spectral-evidence-${Date.now()}.json`, bundle);
  }

  const psdCanvas = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = psdCanvas.current;
    if (!canvas || !frame) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth || 800;
    const h = canvas.clientHeight || 160;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#0b0f14";
    ctx.fillRect(0, 0, w, h);
    const bins = frame.multitaperDb.length;
    let dbMin = Infinity;
    let dbMax = -Infinity;
    for (let k = 1; k < bins; k++) {
      dbMin = Math.min(dbMin, frame.multitaperDb[k], frame.cfarThresholdDb[k]);
      dbMax = Math.max(dbMax, frame.multitaperDb[k], frame.cfarThresholdDb[k]);
    }
    if (!Number.isFinite(dbMin) || !Number.isFinite(dbMax) || dbMax - dbMin < 6) {
      dbMin = -20;
      dbMax = 80;
    } else {
      dbMin -= 6;
      dbMax += 6;
    }
    const yOf = (db: number) => h - ((db - dbMin) / (dbMax - dbMin)) * h;
    ctx.strokeStyle = "#39ff8f";
    ctx.beginPath();
    for (let k = 0; k < bins; k++) {
      const x = (k / (bins - 1)) * w;
      const y = yOf(frame.multitaperDb[k]);
      if (k === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.strokeStyle = "rgba(255,80,80,0.85)";
    ctx.beginPath();
    for (let k = 0; k < bins; k++) {
      const x = (k / (bins - 1)) * w;
      const y = yOf(frame.cfarThresholdDb[k]);
      if (k === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.fillStyle = "#ffb020";
    for (const det of frame.telemetry.detections) {
      const x = (det.bin / (bins - 1)) * w;
      ctx.fillRect(x - 1, 0, 2, h);
    }
  }, [frame]);

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <span className="rounded-md border border-probe-border bg-probe-surface px-2.5 py-1 text-xs font-mono font-semibold uppercase tracking-wider text-probe-accent">
            NeuraProbe · Spectral Command
          </span>
          <span className="text-xs text-probe-muted">CG-MRSSM hybrid FFT / forensic spectrograph</span>
        </div>
        <h1 className="text-3xl font-semibold text-probe-ink sm:text-4xl">Spectral Command View</h1>
        <p className="max-w-3xl text-sm text-probe-muted">
          Multi-resolution Gaussian reassignment, DPSS multitaper PSD, synchrosqueezing, OS-CFAR, and a
          SHA-256 evidence chain. Demo stimuli run entirely on-device; the microphone path is optional.
        </p>
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-2 rounded-2xl border border-probe-border bg-probe-surface p-4">
        {PRESETS.map((id) => (
          <button
            key={id}
            type="button"
            onClick={() => setPreset(id)}
            className={clsx(
              "rounded-lg px-3 py-1.5 text-xs font-semibold uppercase tracking-wider",
              preset === id ? "bg-probe-accent text-probe-bg" : "border border-probe-border text-probe-muted"
            )}
          >
            {id}
          </button>
        ))}
        <span className="mx-2 hidden h-5 w-px bg-probe-border sm:block" />
        {DEMOS.map((d) => (
          <button
            key={d.id}
            type="button"
            onClick={() => setDemo(d.id)}
            className={clsx(
              "rounded-lg px-3 py-1.5 text-xs",
              demo === d.id ? "bg-probe-surface2 text-probe-ink" : "text-probe-muted"
            )}
          >
            {d.label}
          </button>
        ))}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => start("demo")}
          className="rounded-lg bg-probe-accent px-4 py-2 text-sm font-semibold text-probe-bg shadow-glow-probe"
        >
          {running && source === "demo" ? "Restart demo" : "Run demo stimulus"}
        </button>
        <button
          type="button"
          onClick={() => start("mic")}
          className="rounded-lg border border-probe-border bg-probe-surface2 px-4 py-2 text-sm font-semibold text-probe-ink"
        >
          Start microphone
        </button>
        <button
          type="button"
          onClick={stop}
          disabled={!running}
          className="rounded-lg border border-rose-500/50 px-4 py-2 text-sm font-semibold text-rose-300 disabled:opacity-40"
        >
          Stop
        </button>
        <button
          type="button"
          onClick={exportEvidence}
          disabled={!frame}
          className="rounded-lg border border-probe-accent/50 bg-probe-accent/10 px-4 py-2 text-sm font-semibold text-probe-accent disabled:opacity-40"
        >
          Export forensic evidence
        </button>
        <span className="text-xs font-mono text-probe-muted">
          {running ? `${source} · ${preset}` : "idle"}
        </span>
      </div>

      {error && (
        <div className="mt-3 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300">{error}</div>
      )}

      <div className="mt-6 flex flex-wrap gap-2 text-xs">
        {(["standard", "reassigned", "synchrosqueezed"] as SpectrogramMode[]).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => {
              setMode(m);
              historyRef.current = [];
              setHistory([]);
            }}
            className={clsx(
              "rounded px-2 py-1",
              mode === m ? "bg-probe-accent text-probe-bg font-semibold" : "text-probe-muted"
            )}
          >
            {m}
          </button>
        ))}
      </div>

      <div className="mt-3">
        <SpectralWaterfall frame={frame} mode={mode} history={history} />
      </div>

      <div className="mt-4 rounded-2xl border border-probe-border bg-probe-surface p-4">
        <div className="mb-2 flex items-center justify-between text-xs">
          <span className="font-semibold uppercase tracking-wider text-probe-accent">Multitaper PSD + OS-CFAR</span>
          <span className="font-mono text-probe-muted">green = PSD · red = CFAR threshold</span>
        </div>
        <canvas ref={psdCanvas} className="block h-[160px] w-full rounded-xl bg-[#0b0f14]" />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <TelemetryCard
          label="Spectral kurtosis"
          value={frame ? frame.telemetry.spectralKurtosisPeak.toFixed(2) : "—"}
          hint={frame ? `peak @ ${Math.round(frame.telemetry.spectralKurtosisPeakHz)} Hz` : "idle"}
        />
        <TelemetryCard
          label="Phase coherence"
          value={frame ? frame.telemetry.phaseCoherence.toFixed(3) : "—"}
          hint={frame ? `Parseval ${frame.telemetry.parsevalRatio.toFixed(6)}` : "idle"}
        />
        <TelemetryCard
          label="CFAR detections"
          value={frame ? String(frame.telemetry.detections.length) : "—"}
          hint={frame ? `Pfa bound ${preset === "tonal" ? "1e-5" : "1e-4"}` : "idle"}
        />
        <TelemetryCard
          label="Frame latency"
          value={frame ? `${frame.latencyMs.toFixed(1)} ms` : "—"}
          hint={frame ? `chain ${frame.chainDigest.slice(0, 12)}…` : "idle"}
        />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-probe-border bg-probe-surface p-4">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-probe-accent">Reassigned peaks</h2>
          <ul className="mt-3 space-y-1 font-mono text-xs text-probe-ink">
            {(frame?.peaks ?? []).slice(0, 8).map((p) => (
              <li key={`${p.bin}-${p.freqHz}`}>
                {p.instantaneousHz.toFixed(2)} Hz · {p.db.toFixed(1)} dB · bin {p.bin}
              </li>
            ))}
            {!frame && <li className="text-probe-muted">No peaks yet.</li>}
          </ul>
        </div>
        <div className="rounded-2xl border border-probe-border bg-probe-surface p-4">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-probe-accent">
            Cross-spectral GCC-PHAT
          </h2>
          <p className="mt-2 text-xs text-probe-muted">
            Built-in calibration pair: broadband noise vs. a 17-sample delayed copy. This delay estimate feeds
            the TDoA geolocation pipeline.
          </p>
          <div className="mt-3 font-mono text-2xl text-probe-ink">
            {gcc ? `${gcc.delaySamples.toFixed(2)} samples` : "—"}
          </div>
          <div className="mt-1 text-xs text-probe-muted">
            Peak correlation {gcc ? gcc.coherenceMean.toFixed(3) : "—"} · cyclostationary{" "}
            {frame?.telemetry.cyclostationaryHz
              ? `${frame.telemetry.cyclostationaryHz.toFixed(1)} Hz`
              : "none"}
          </div>
          {frame?.telemetry.comb && (
            <div className="mt-2 text-xs text-amber-300">
              Harmonic comb f0 ≈ {frame.telemetry.comb.fundamentalHz.toFixed(1)} Hz ·{" "}
              {frame.telemetry.comb.harmonicCount} lines
            </div>
          )}
        </div>
      </div>

      <div className="mt-6 rounded-2xl border border-probe-border bg-probe-surface p-4">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-probe-accent">Universal decoder inputs</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className="rounded-lg border border-probe-border px-3 py-1.5 text-xs" onClick={() => { setDecodeRate(48000); setDecodeSamples(amSignal(8192, 48000, 4000, 200)); }}>
            AM 4 kHz
          </button>
          <button type="button" className="rounded-lg border border-probe-border px-3 py-1.5 text-xs" onClick={() => { setDecodeRate(48000); setDecodeSamples(fmSignal(8192, 48000, 5000, 150, 400)); }}>
            FM 5 kHz
          </button>
          <button type="button" className="rounded-lg border border-probe-border px-3 py-1.5 text-xs" onClick={() => { setDecodeRate(48000); setDecodeSamples(fskSignal(2560, 48000, 1200, 2200, 300, [1, 0, 1, 1, 0, 0, 1, 0, 1, 0, 1, 0, 1, 1, 0, 1])); }}>
            FSK bits
          </button>
          <button type="button" className="rounded-lg border border-probe-border px-3 py-1.5 text-xs" onClick={() => { setDecodeRate(48000); setDecodeSamples(dtmfSignal(48000, "159")); }}>
            DTMF 159
          </button>
          <button type="button" className="rounded-lg border border-probe-border px-3 py-1.5 text-xs" onClick={() => { setDecodeRate(48000); setDecodeSamples(ultrasonicBeacon(8192, 48000)); }}>
            Ultrasonic beacon
          </button>
          <label className="cursor-pointer rounded-lg border border-probe-accent/50 px-3 py-1.5 text-xs text-probe-accent">
            Upload WAV / PCM
            <input
              type="file"
              accept="audio/wav,audio/*,.wav,.pcm"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                const buf = await file.arrayBuffer();
                try {
                  const decoded = decodeWavPcm(buf);
                  setDecodeRate(decoded.sampleRate);
                  setDecodeSamples(decoded.samples);
                } catch {
                  const pcm = new Float32Array(buf);
                  setDecodeRate(48000);
                  setDecodeSamples(pcm);
                }
              }}
            />
          </label>
        </div>
      </div>

      <PlaybackDeck samples={decodeSamples} sampleRate={decodeRate} />
    </div>
  );
}

function TelemetryCard({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-2xl border border-probe-border bg-probe-surface p-4">
      <div className="text-[11px] font-mono uppercase tracking-wider text-probe-muted">{label}</div>
      <div className="mt-2 font-mono text-2xl font-bold text-probe-ink">{value}</div>
      <div className="mt-1 text-xs text-probe-muted">{hint}</div>
    </div>
  );
}
