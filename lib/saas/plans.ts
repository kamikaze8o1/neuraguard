export type PlanId = "free" | "pro" | "enterprise";

export interface PlanDefinition {
  id: PlanId;
  name: string;
  monthlyUsd: number;
  framesPerDay: number;
  decoderJobsPerDay: number;
  exportsPerDay: number;
  apiRequestsPerDay: number;
  stripePriceEnv: string;
}

export const PLANS: Record<PlanId, PlanDefinition> = {
  free: {
    id: "free",
    name: "Free",
    monthlyUsd: 0,
    framesPerDay: 2000,
    decoderJobsPerDay: 40,
    exportsPerDay: 20,
    apiRequestsPerDay: 100,
    stripePriceEnv: "",
  },
  pro: {
    id: "pro",
    name: "Pro",
    monthlyUsd: 49,
    framesPerDay: 100000,
    decoderJobsPerDay: 2000,
    exportsPerDay: 500,
    apiRequestsPerDay: 10000,
    stripePriceEnv: "STRIPE_PRICE_PRO",
  },
  enterprise: {
    id: "enterprise",
    name: "Enterprise Forensic",
    monthlyUsd: 299,
    framesPerDay: 2000000,
    decoderJobsPerDay: 50000,
    exportsPerDay: 10000,
    apiRequestsPerDay: 200000,
    stripePriceEnv: "STRIPE_PRICE_ENTERPRISE",
  },
};

export type UsageKind = "frames" | "decoderJobs" | "exports" | "apiRequests";

export function planLimit(plan: PlanId, kind: UsageKind): number {
  const def = PLANS[plan];
  if (kind === "frames") return def.framesPerDay;
  if (kind === "decoderJobs") return def.decoderJobsPerDay;
  if (kind === "exports") return def.exportsPerDay;
  return def.apiRequestsPerDay;
}
