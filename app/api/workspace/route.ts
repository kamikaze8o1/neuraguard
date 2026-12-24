import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/saas/auth";
import {
  createApiKey,
  getUsage,
  listApiKeys,
  listSessions,
  revokeApiKey,
  saasMode,
} from "@/lib/saas/store";
import { PLANS } from "@/lib/saas/plans";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const auth = authenticateRequest(req);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  return NextResponse.json({
    mode: saasMode(),
    stripeEnabled: Boolean(process.env.STRIPE_SECRET_KEY),
    workspace: auth.workspace,
    plan: PLANS[auth.workspace.plan],
    usage: getUsage(auth.workspace.id),
    apiKeys: listApiKeys(auth.workspace.id).map((k) => ({
      id: k.id,
      name: k.name,
      prefix: k.prefix,
      createdAt: k.createdAt,
      revokedAt: k.revokedAt,
    })),
    sessions: listSessions(auth.workspace.id).map((s) => ({
      id: s.id,
      title: s.title,
      hash: s.hash,
      kind: s.kind,
      createdAt: s.createdAt,
      verifyPath: `/verify/${s.hash}`,
    })),
  });
}

export async function POST(req: Request) {
  const auth = authenticateRequest(req);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const body = (await req.json()) as { action?: string; name?: string; keyId?: string };
  if (body.action === "create-key") {
    const created = createApiKey(auth.workspace.id, body.name || "Workspace key");
    return NextResponse.json({
      id: created.record.id,
      name: created.record.name,
      prefix: created.record.prefix,
      secret: created.secret,
    });
  }
  if (body.action === "revoke-key" && body.keyId) {
    const ok = revokeApiKey(auth.workspace.id, body.keyId);
    return NextResponse.json({ ok }, { status: ok ? 200 : 404 });
  }
  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
