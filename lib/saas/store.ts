import { hashSecret, randomToken } from "./crypto";
import { planLimit, type PlanId, type UsageKind } from "./plans";

export interface Workspace {
  id: string;
  name: string;
  ownerEmail: string;
  plan: PlanId;
  stripeCustomerId: string | null;
  createdAt: string;
}

export interface ApiKeyRecord {
  id: string;
  workspaceId: string;
  name: string;
  hash: string;
  prefix: string;
  createdAt: string;
  revokedAt: string | null;
}

export interface UsageDay {
  workspaceId: string;
  day: string;
  frames: number;
  decoderJobs: number;
  exports: number;
  apiRequests: number;
}

export interface SavedSession {
  id: string;
  workspaceId: string;
  title: string;
  hash: string;
  kind: "analyze" | "decode" | "export";
  payload: unknown;
  createdAt: string;
  sharePublic: boolean;
}

interface StoreShape {
  workspaces: Workspace[];
  apiKeys: ApiKeyRecord[];
  usage: UsageDay[];
  sessions: SavedSession[];
}

const g = globalThis as typeof globalThis & { __ngSaasStore?: StoreShape };

function store(): StoreShape {
  if (!g.__ngSaasStore) {
    g.__ngSaasStore = { workspaces: [], apiKeys: [], usage: [], sessions: [] };
    ensureDemoWorkspace();
  }
  return g.__ngSaasStore;
}

export function resetSaasStore(): void {
  g.__ngSaasStore = { workspaces: [], apiKeys: [], usage: [], sessions: [] };
  ensureDemoWorkspace();
}

export function saasMode(): "supabase" | "local" {
  return process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY ? "supabase" : "local";
}

export function ensureDemoWorkspace(): Workspace {
  const s = store();
  let ws = s.workspaces.find((w) => w.id === "ws_demo");
  if (!ws) {
    ws = {
      id: "ws_demo",
      name: "Demo Workspace",
      ownerEmail: "demo@neuraguard.local",
      plan: "pro",
      stripeCustomerId: null,
      createdAt: new Date().toISOString(),
    };
    s.workspaces.push(ws);
  }
  return ws;
}

export function listWorkspaces(): Workspace[] {
  return store().workspaces.slice();
}

export function getWorkspace(id: string): Workspace | null {
  return store().workspaces.find((w) => w.id === id) ?? null;
}

export function createWorkspace(name: string, ownerEmail: string, plan: PlanId = "free"): Workspace {
  const ws: Workspace = {
    id: randomToken("ws_", 8),
    name,
    ownerEmail,
    plan,
    stripeCustomerId: null,
    createdAt: new Date().toISOString(),
  };
  store().workspaces.push(ws);
  return ws;
}

export function setWorkspacePlan(workspaceId: string, plan: PlanId, stripeCustomerId?: string | null): void {
  const ws = getWorkspace(workspaceId);
  if (!ws) return;
  ws.plan = plan;
  if (stripeCustomerId !== undefined) ws.stripeCustomerId = stripeCustomerId;
}

export function createApiKey(workspaceId: string, name: string): { record: ApiKeyRecord; secret: string } {
  const secret = randomToken("ngk_", 24);
  const record: ApiKeyRecord = {
    id: randomToken("key_", 6),
    workspaceId,
    name,
    hash: hashSecret(secret),
    prefix: secret.slice(0, 10),
    createdAt: new Date().toISOString(),
    revokedAt: null,
  };
  store().apiKeys.push(record);
  return { record, secret };
}

export function listApiKeys(workspaceId: string): ApiKeyRecord[] {
  return store().apiKeys.filter((k) => k.workspaceId === workspaceId);
}

export function revokeApiKey(workspaceId: string, keyId: string): boolean {
  const key = store().apiKeys.find((k) => k.id === keyId && k.workspaceId === workspaceId);
  if (!key) return false;
  key.revokedAt = new Date().toISOString();
  return true;
}

export function resolveApiKey(secret: string): { workspace: Workspace; key: ApiKeyRecord } | null {
  const hash = hashSecret(secret);
  const key = store().apiKeys.find((k) => k.hash === hash && !k.revokedAt);
  if (!key) return null;
  const workspace = getWorkspace(key.workspaceId);
  if (!workspace) return null;
  return { workspace, key };
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

export function getUsage(workspaceId: string): UsageDay {
  const s = store();
  const day = today();
  let row = s.usage.find((u) => u.workspaceId === workspaceId && u.day === day);
  if (!row) {
    row = { workspaceId, day, frames: 0, decoderJobs: 0, exports: 0, apiRequests: 0 };
    s.usage.push(row);
  }
  return row;
}

export function consumeQuota(workspaceId: string, kind: UsageKind, amount = 1): { ok: boolean; usage: UsageDay; limit: number } {
  const ws = getWorkspace(workspaceId);
  if (!ws) return { ok: false, usage: getUsage(workspaceId), limit: 0 };
  const usage = getUsage(workspaceId);
  const limit = planLimit(ws.plan, kind);
  if (usage[kind] + amount > limit) return { ok: false, usage, limit };
  usage[kind] += amount;
  return { ok: true, usage, limit };
}

export function saveSession(input: Omit<SavedSession, "id" | "createdAt">): SavedSession {
  const session: SavedSession = {
    ...input,
    id: randomToken("ses_", 8),
    createdAt: new Date().toISOString(),
  };
  store().sessions.unshift(session);
  return session;
}

export function listSessions(workspaceId: string): SavedSession[] {
  return store().sessions.filter((s) => s.workspaceId === workspaceId);
}

export function getSessionByHash(hash: string): SavedSession | null {
  return store().sessions.find((s) => s.hash === hash) ?? null;
}

export function getSessionForWorkspace(workspaceId: string, sessionId: string): SavedSession | null {
  return store().sessions.find((s) => s.workspaceId === workspaceId && s.id === sessionId) ?? null;
}
