import { NextResponse } from "next/server";
import { verifyStripeSignature } from "@/lib/saas/crypto";
import { setWorkspacePlan } from "@/lib/saas/store";
import type { PlanId } from "@/lib/saas/plans";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "Webhook secret not configured", gated: true }, { status: 503 });
  }
  const payload = await req.text();
  const ok = await verifyStripeSignature(payload, req.headers.get("stripe-signature"), secret);
  if (!ok) return NextResponse.json({ error: "Invalid signature" }, { status: 400 });

  const event = JSON.parse(payload) as {
    type: string;
    data: { object: { metadata?: { workspaceId?: string; plan?: PlanId }; customer?: string } };
  };
  if (event.type === "checkout.session.completed") {
    const workspaceId = event.data.object.metadata?.workspaceId;
    const plan = event.data.object.metadata?.plan ?? "pro";
    if (workspaceId) setWorkspacePlan(workspaceId, plan, event.data.object.customer ?? null);
  }
  return NextResponse.json({ received: true });
}
