import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/saas/auth";
import { getStripe, priceIdForPlan, stripeEnabled } from "@/lib/saas/stripe";
import type { PlanId } from "@/lib/saas/plans";

export const runtime = "nodejs";

export async function POST(req: Request) {
  if (!stripeEnabled()) {
    return NextResponse.json(
      { error: "Stripe is not configured. Set STRIPE_SECRET_KEY to enable checkout.", gated: true },
      { status: 503 }
    );
  }
  const auth = authenticateRequest(req);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const body = (await req.json()) as { plan?: PlanId };
  const plan = body.plan ?? "pro";
  const price = priceIdForPlan(plan);
  if (!price) return NextResponse.json({ error: `No Stripe price configured for ${plan}` }, { status: 400 });

  const stripe = getStripe();
  if (!stripe) return NextResponse.json({ error: "Stripe unavailable" }, { status: 503 });
  const origin = process.env.NEXT_PUBLIC_APP_URL || new URL(req.url).origin;
  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    line_items: [{ price, quantity: 1 }],
    success_url: `${origin}/workspace?checkout=success`,
    cancel_url: `${origin}/pricing?checkout=cancel`,
    client_reference_id: auth.workspace.id,
    metadata: { workspaceId: auth.workspace.id, plan },
    integration_identifier: "neuraguard-saas-k7m2p9qx",
  });
  return NextResponse.json({ url: session.url });
}
