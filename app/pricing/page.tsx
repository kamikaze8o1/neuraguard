import type { Metadata } from "next";
import { PricingTable } from "@/components/saas/PricingTable";

export const metadata: Metadata = { title: "Pricing" };

export default function PricingPage() {
  return (
    <div className="side-probe bg-probe-gradient min-h-full">
      <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
        <p className="text-xs font-semibold uppercase tracking-widest text-probe-accent">NeuraGuard SaaS</p>
        <h1 className="mt-2 text-3xl font-semibold text-probe-ink">Plans for forensic spectral work</h1>
        <p className="mt-2 max-w-2xl text-sm text-probe-muted">
          Local and Vercel preview builds run in demo workspace mode when Stripe and Supabase keys are unset.
          Production checkout uses Stripe Billing.
        </p>
        <div className="mt-8">
          <PricingTable />
        </div>
      </div>
    </div>
  );
}
