"use client";

import { useEffect, useRef, useState } from "react";
import {
  decodeSignal,
  encodeWavPcm16,
  softLimit,
  timeStretch,
  type DecodeJobResult,
  type PlaybackMode,
} from "@/lib/probe/spectral/decoder";
import clsx from "@/lib/clsx";

interface PlaybackDeckProps {
  samples: Float32Array | null;
  sampleRate: number;
  onDecoded?: (job: DecodeJobResult) => void;
}

const MODES: Array<{ id: PlaybackMode; label: string }> = [
  { id: "original", label: "Original" },
  { id: "isolated", label: "Isolated component" },
  { id: "baseband", label: "Demodulated baseband" },
  { id: "heterodyne", label: "Heterodyne / audible" },
];

export function PlaybackDeck({ samples, sampleRate, onDecoded }: PlaybackDeckProps) {
  const [job, setJob] = useState<DecodeJobResult | null>(null);
  const [mode, setMode] = useState<PlaybackMode>("original");
  const [playing, setPlaying] = useState(false);
  const [stretch, setStretch] = useState(1);
  const [loop, setLoop] = useState(true);
  const [carrierNudge, setCarrierNudge] = useState(0);
  const ctxRef = useRef<AudioContext | null>(null);
  const srcRef = useRef<AudioBufferSourceNode | null>(null);

  useEffect(() => {
    if (!samples || samples.length < 256) {
      setJob(null);
      return;
    }
    const next = decodeSignal(samples, sampleRate);
    setJob(next);
    onDecoded?.(next);
  }, [samples, sampleRate, onDecoded]);

  function bufferForMode(): Float32Array | null {
    if (!job) return null;
    if (mode === "isolated") return job.isolated;
    if (mode === "baseband") return job.baseband;
    if (mode === "heterodyne") return job.heterodyne;
    return job.original;
  }

  async function play() {
    const raw = bufferForMode();
    if (!raw) return;
    stop();
    const stretched = stretch === 1 ? raw : timeStretch(raw, sampleRate, stretch);
    const limited = softLimit(stretched, 0.85);
    const ctx = new AudioContext({ sampleRate });
    const buffer = ctx.createBuffer(1, limited.length, sampleRate);
    buffer.copyToChannel(limited, 0);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = loop;
    const gain = ctx.createGain();
    gain.gain.value = 0.7;
    src.connect(gain);
    gain.connect(ctx.destination);
    src.start();
    ctxRef.current = ctx;
    srcRef.current = src;
    setPlaying(true);
    src.onended = () => setPlaying(false);
  }

  function stop() {
    srcRef.current?.stop();
    srcRef.current = null;
    ctxRef.current?.close().catch(() => undefined);
    ctxRef.current = null;
    setPlaying(false);
  }

  function exportWav(kind: PlaybackMode) {
    if (!job) return;
    const data =
      kind === "isolated" ? job.isolated : kind === "baseband" ? job.baseband : kind === "heterodyne" ? job.heterodyne : job.original;
    const wav = encodeWavPcm16(data, sampleRate);
    const blob = new Blob([wav], { type: "audio/wav" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `neuraguard-${kind}-${Date.now()}.wav`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const cls = job?.report.classification;

  return (
    <div className="mt-6 rounded-2xl border border-probe-border bg-probe-surface p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wider text-probe-accent">Decoder &amp; playback deck</h2>
          <p className="text-xs text-probe-muted">
            Carrier lock, modulation classification, baseband extraction, and phase-coherent A/B audition.
          </p>
        </div>
        <div className="font-mono text-xs text-probe-muted">
          {cls ? `${cls.kind} · ${cls.carrierHz.toFixed(2)} Hz · conf ${(cls.confidence * 100).toFixed(0)}%` : "Load a signal to decode"}
        </div>
      </div>

      {cls && (
        <div className="mt-4 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
          <Metric label="SNR" value={`${job?.report.snrDb.toFixed(1)} dB`} />
          <Metric label="Bandwidth" value={`${cls.bandwidthHz.toFixed(1)} Hz`} />
          <Metric label="Mod rate" value={`${cls.modulationRateHz.toFixed(1)} Hz`} />
          <Metric label="Digital" value={job?.report.digital.dtmfDigits || job?.report.digital.bits || "—"} />
        </div>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        {MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => setMode(m.id)}
            className={clsx(
              "rounded-lg px-3 py-1.5 text-xs",
              mode === m.id ? "bg-probe-accent text-probe-bg font-semibold" : "border border-probe-border text-probe-muted"
            )}
          >
            {m.label}
          </button>
        ))}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3 text-xs">
        <button
          type="button"
          onClick={playing ? stop : play}
          disabled={!job}
          className="rounded-lg bg-probe-accent px-4 py-2 font-semibold text-probe-bg disabled:opacity-40"
        >
          {playing ? "Stop" : "Play"}
        </button>
        <label className="flex items-center gap-2 text-probe-muted">
          <input type="checkbox" checked={loop} onChange={(e) => setLoop(e.target.checked)} />
          Loop
        </label>
        <label className="flex items-center gap-2 text-probe-muted">
          Stretch {stretch.toFixed(2)}×
          <input
            type="range"
            min={0.5}
            max={4}
            step={0.25}
            value={stretch}
            onChange={(e) => setStretch(Number(e.target.value))}
          />
        </label>
        <label className="flex items-center gap-2 text-probe-muted">
          Carrier fine-tune {carrierNudge} Hz
          <input
            type="range"
            min={-50}
            max={50}
            step={1}
            value={carrierNudge}
            onChange={(e) => setCarrierNudge(Number(e.target.value))}
          />
        </label>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" disabled={!job} onClick={() => exportWav("isolated")} className="rounded-lg border border-probe-border px-3 py-1.5 text-xs text-probe-ink disabled:opacity-40">
          Export isolated WAV
        </button>
        <button type="button" disabled={!job} onClick={() => exportWav("baseband")} className="rounded-lg border border-probe-border px-3 py-1.5 text-xs text-probe-ink disabled:opacity-40">
          Export baseband WAV
        </button>
      </div>
      {job && (
        <p className="mt-3 font-mono text-[11px] text-probe-muted">Provenance {job.report.provenanceHash.slice(0, 24)}…</p>
      )}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-probe-border bg-probe-bg p-3">
      <div className="text-[10px] uppercase tracking-wider text-probe-muted">{label}</div>
      <div className="mt-1 font-mono text-probe-ink">{value}</div>
    </div>
  );
}
