"use client";

import { useEffect, useRef } from "react";
import type { SpectralFrameResult, SpectrogramMode } from "@/lib/probe/spectral";

interface SpectralWaterfallProps {
  frame: SpectralFrameResult | null;
  mode: SpectrogramMode;
  history: Float32Array[];
}

function colorFor(db: number, dbMin: number, dbMax: number): [number, number, number] {
  const span = Math.max(12, dbMax - dbMin);
  const linear = Math.max(0, Math.min(1, (db - dbMin) / span));
  const t = Math.pow(linear, 1.2);
  if (t < 0.33) {
    const u = t / 0.33;
    return [8, Math.round(20 + 80 * u), Math.round(30 + 90 * u)];
  }
  if (t < 0.66) {
    const u = (t - 0.33) / 0.33;
    return [Math.round(20 + 200 * u), Math.round(100 + 80 * u), Math.round(120 - 80 * u)];
  }
  const u = (t - 0.66) / 0.34;
  return [255, Math.round(180 + 50 * u), Math.round(40 + 80 * u)];
}

export function columnFromFrame(frame: SpectralFrameResult, mode: SpectrogramMode): Float32Array {
  const src =
    mode === "synchrosqueezed" ? frame.squeezedDb : mode === "reassigned" ? frame.squeezedDb : frame.stftDb;
  const out = new Float32Array(src.length);
  if (mode === "synchrosqueezed") {
    for (let i = 0; i < src.length; i++) {
      // Empty squeezed bins keep the STFT floor so the display does not
      // punch black holes through the noise bed.
      out[i] = src[i] > -139 ? src[i] : frame.stftDb[i];
    }
    return out;
  }
  if (mode !== "reassigned") {
    for (let i = 0; i < src.length; i++) out[i] = src[i];
    return out;
  }
  out.fill(-140);
  for (let k = 1; k < src.length - 1; k++) {
    const mag = Math.pow(10, frame.stftDb[k] / 20);
    if (mag < 1e-5) continue;
    const target = Math.round(frame.instantaneousHz[k] / frame.binHz);
    if (target >= 0 && target < out.length) {
      const db = frame.stftDb[k];
      if (db > out[target]) out[target] = db;
    }
  }
  return out;
}

export function SpectralWaterfall({ frame, mode, history }: SpectralWaterfallProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    const cssW = canvas.clientWidth || 800;
    const cssH = canvas.clientHeight || 240;
    const pixW = Math.max(1, Math.floor(cssW * dpr));
    const pixH = Math.max(1, Math.floor(cssH * dpr));
    canvas.width = pixW;
    canvas.height = pixH;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#0b0f14";
    ctx.fillRect(0, 0, pixW, pixH);

    if (!history.length) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = "rgba(147,163,179,0.7)";
      ctx.font = "12px ui-monospace, monospace";
      ctx.fillText("Spectrogram idle — start a demo stimulus or the microphone.", 16, cssH / 2);
      return;
    }

    const cols = history.length;
    const bins = history[0].length;
    let dbMin = Infinity;
    let dbMax = -Infinity;
    for (const col of history) {
      for (let k = 1; k < col.length; k++) {
        const v = col[k];
        if (!Number.isFinite(v)) continue;
        if (v < dbMin) dbMin = v;
        if (v > dbMax) dbMax = v;
      }
    }
    if (!Number.isFinite(dbMin) || !Number.isFinite(dbMax)) {
      dbMin = -90;
      dbMax = -10;
    } else {
      // Keep the noise floor dark so a carrier 30–40 dB above the bed reads as a line.
      dbMin = dbMax - 52;
    }

    const img = ctx.createImageData(pixW, pixH);
    for (let x = 0; x < pixW; x++) {
      const col = history[Math.min(cols - 1, Math.floor((x / pixW) * cols))];
      for (let y = 0; y < pixH; y++) {
        const bin = Math.min(bins - 1, Math.floor(((pixH - 1 - y) / pixH) * bins));
        const [r, g, b] = colorFor(col[bin] ?? -140, dbMin, dbMax);
        const idx = (y * pixW + x) * 4;
        img.data[idx] = r;
        img.data[idx + 1] = g;
        img.data[idx + 2] = b;
        img.data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (frame) {
      ctx.fillStyle = "rgba(255,176,32,0.85)";
      ctx.font = "10px ui-monospace, monospace";
      ctx.fillText(`${mode} · ${frame.binHz.toFixed(2)} Hz/bin · frame ${frame.frameIndex}`, 8, 14);
      for (const det of frame.telemetry.detections.slice(0, 8)) {
        const y = cssH - (det.freqHz / (frame.sampleRate / 2)) * cssH;
        ctx.strokeStyle = "rgba(255,80,80,0.8)";
        ctx.beginPath();
        ctx.moveTo(cssW - 18, y);
        ctx.lineTo(cssW - 4, y);
        ctx.stroke();
      }
    }
  }, [frame, mode, history]);

  return (
    <canvas
      ref={canvasRef}
      className="block h-[220px] w-full rounded-xl border border-probe-border bg-[#0b0f14] sm:h-[260px]"
    />
  );
}
