import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/saas/auth";
import { getStripe, stripeEnabled } from "@/lib/saas/stripe";

export const runtime = "nodejs";

export async function POST(req: Request) {
  if (!stripeEnabled()) {
    return NextResponse.json({ error: "Stripe is not configured.", gated: true }, { status: 503 });
  }
  const auth = authenticateRequest(req);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  if (!auth.workspace.stripeCustomerId) {
    return NextResponse.json({ error: "No Stripe customer on this workspace yet." }, { status: 400 });
  }
  const stripe = getStripe();
  if (!stripe) return NextResponse.json({ error: "Stripe unavailable" }, { status: 503 });
  const origin = process.env.NEXT_PUBLIC_APP_URL || new URL(req.url).origin;
  const portal = await stripe.billingPortal.sessions.create({
    customer: auth.workspace.stripeCustomerId,
    return_url: `${origin}/workspace`,
  });
  return NextResponse.json({ url: portal.url });
}
