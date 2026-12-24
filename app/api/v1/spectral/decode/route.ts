import { NextResponse } from "next/server";
import { decodeSignal } from "@/lib/probe/spectral/decoder";
import { authenticateRequest } from "@/lib/saas/auth";
import { consumeQuota, saveSession } from "@/lib/saas/store";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const auth = authenticateRequest(req);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const apiQuota = consumeQuota(auth.workspace.id, "apiRequests");
  if (!apiQuota.ok) return NextResponse.json({ error: "API quota exceeded", limit: apiQuota.limit }, { status: 429 });
  const jobQuota = consumeQuota(auth.workspace.id, "decoderJobs");
  if (!jobQuota.ok) return NextResponse.json({ error: "Decoder quota exceeded", limit: jobQuota.limit }, { status: 429 });

  const body = (await req.json()) as { sampleRate?: number; samples?: number[] };
  const sampleRate = body.sampleRate ?? 48000;
  const samples = body.samples ?? [];
  if (!Array.isArray(samples) || samples.length < 256) {
    return NextResponse.json({ error: "samples must contain at least 256 PCM values" }, { status: 400 });
  }

  const job = decodeSignal(samples, sampleRate);
  const session = saveSession({
    workspaceId: auth.workspace.id,
    title: `Decode ${job.report.classification.kind}`,
    hash: job.report.provenanceHash,
    kind: "decode",
    payload: job.report,
    sharePublic: true,
  });

  return NextResponse.json({
    workspaceId: auth.workspace.id,
    demo: auth.demo,
    report: job.report,
    sessionId: session.id,
    verifyPath: `/verify/${session.hash}`,
  });
}
