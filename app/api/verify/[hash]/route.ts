import { NextResponse } from "next/server";
import { getSessionByHash } from "@/lib/saas/store";

export const runtime = "nodejs";

export async function GET(_req: Request, ctx: { params: Promise<{ hash: string }> }) {
  const { hash } = await ctx.params;
  const session = getSessionByHash(hash);
  if (!session || !session.sharePublic) {
    return NextResponse.json({ error: "Evidence hash not found" }, { status: 404 });
  }
  return NextResponse.json({
    hash: session.hash,
    title: session.title,
    kind: session.kind,
    createdAt: session.createdAt,
    payload: session.payload,
    verified: true,
  });
}
