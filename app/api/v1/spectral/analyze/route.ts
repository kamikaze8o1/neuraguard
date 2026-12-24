import { NextResponse } from "next/server";
import { SpectralEngine } from "@/lib/probe/spectral/engine";
import { authenticateRequest } from "@/lib/saas/auth";
import { consumeQuota, saveSession } from "@/lib/saas/store";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const auth = authenticateRequest(req);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const quota = consumeQuota(auth.workspace.id, "apiRequests");
  if (!quota.ok) return NextResponse.json({ error: "API quota exceeded", limit: quota.limit }, { status: 429 });

  const body = (await req.json()) as { sampleRate?: number; samples?: number[]; preset?: "forensic" | "ultrasonic" | "transient" | "tonal" };
  const sampleRate = body.sampleRate ?? 48000;
  const samples = body.samples ?? [];
  if (!Array.isArray(samples) || samples.length < 256) {
    return NextResponse.json({ error: "samples must contain at least 256 PCM values" }, { status: 400 });
  }

  const framesQuota = consumeQuota(auth.workspace.id, "frames", Math.ceil(samples.length / 1024));
  if (!framesQuota.ok) {
    return NextResponse.json({ error: "Frame quota exceeded", limit: framesQuota.limit }, { status: 429 });
  }

  const engine = new SpectralEngine(sampleRate, body.preset ?? "forensic");
  const frameSize = engine.config.frameSize;
  const hop = engine.config.hopSize;
  const frames = [];
  for (let offset = 0; offset + frameSize <= samples.length; offset += hop) {
    const frame = engine.processFrame(samples.slice(offset, offset + frameSize));
    frames.push({
      frameIndex: frame.frameIndex,
      peaks: frame.peaks,
      detections: frame.telemetry.detections,
      chainDigest: frame.chainDigest,
      frameDigest: frame.frameDigest,
    });
    if (frames.length >= 32) break;
  }
  const evidence = engine.exportEvidence();
  const session = saveSession({
    workspaceId: auth.workspace.id,
    title: "API analyze",
    hash: evidence.integrity.bundleDigest,
    kind: "analyze",
    payload: { classification: frames[0]?.peaks ?? [], chainDigest: evidence.chainDigest },
    sharePublic: true,
  });

  return NextResponse.json({
    workspaceId: auth.workspace.id,
    demo: auth.demo,
    frames,
    evidence: {
      schema: evidence.schema,
      configFingerprint: evidence.configFingerprint,
      chainDigest: evidence.chainDigest,
      bundleDigest: evidence.integrity.bundleDigest,
      chainValid: evidence.integrity.chainValid,
    },
    sessionId: session.id,
    verifyPath: `/verify/${session.hash}`,
  });
}
