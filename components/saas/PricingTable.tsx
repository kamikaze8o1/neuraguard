"use client";

import { PLANS, type PlanId } from "@/lib/saas/plans";

export function PricingTable() {
  async function checkout(plan: PlanId) {
    const res = await fetch("/api/billing/checkout", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ plan }),
    });
    const data = (await res.json()) as { url?: string; error?: string };
    if (data.url) window.location.href = data.url;
    else alert(data.error || "Checkout unavailable in local demo mode.");
  }

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
      {(Object.keys(PLANS) as PlanId[]).map((id) => {
        const plan = PLANS[id];
        return (
          <div key={id} className="rounded-2xl border border-probe-border bg-probe-surface p-5">
            <div className="text-xs uppercase tracking-wider text-probe-accent">{plan.name}</div>
            <div className="mt-2 text-3xl font-semibold text-probe-ink">
              ${plan.monthlyUsd}
              <span className="text-sm font-normal text-probe-muted">/mo</span>
            </div>
            <ul className="mt-4 space-y-1 text-xs text-probe-muted">
              <li>{plan.framesPerDay.toLocaleString()} frames / day</li>
              <li>{plan.decoderJobsPerDay.toLocaleString()} decoder jobs / day</li>
              <li>{plan.apiRequestsPerDay.toLocaleString()} API requests / day</li>
              <li>{plan.exportsPerDay.toLocaleString()} forensic exports / day</li>
            </ul>
            {id !== "free" && (
              <button
                type="button"
                onClick={() => checkout(id)}
                className="mt-4 rounded-lg bg-probe-accent px-4 py-2 text-xs font-semibold text-probe-bg"
              >
                Upgrade with Stripe
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
