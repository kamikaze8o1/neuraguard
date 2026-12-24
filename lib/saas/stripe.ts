import Stripe from "stripe";
import { PLANS, type PlanId } from "./plans";

export function stripeEnabled(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY);
}

export function getStripe(): Stripe | null {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return null;
  return new Stripe(key, { apiVersion: "2026-12-16.endive" as Stripe.LatestApiVersion });
}

export function priceIdForPlan(plan: PlanId): string | null {
  const envName = PLANS[plan].stripePriceEnv;
  if (!envName) return null;
  return process.env[envName] ?? null;
}
