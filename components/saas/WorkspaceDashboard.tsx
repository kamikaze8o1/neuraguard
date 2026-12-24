"use client";

import { useEffect, useState } from "react";

interface WorkspacePayload {
  mode: string;
  stripeEnabled: boolean;
  workspace: { id: string; name: string; plan: string; ownerEmail: string };
  usage: { frames: number; decoderJobs: number; exports: number; apiRequests: number };
  apiKeys: Array<{ id: string; name: string; prefix: string; revokedAt: string | null }>;
  sessions: Array<{ id: string; title: string; hash: string; kind: string; verifyPath: string }>;
}

export function WorkspaceDashboard() {
  const [data, setData] = useState<WorkspacePayload | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    const res = await fetch("/api/workspace");
    const json = await res.json();
    if (!res.ok) setError(json.error || "Failed to load workspace");
    else setData(json);
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function createKey() {
    const res = await fetch("/api/workspace", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "create-key", name: "Dashboard key" }),
    });
    const json = await res.json();
    if (json.secret) setSecret(json.secret);
    await refresh();
  }

  async function revoke(keyId: string) {
    await fetch("/api/workspace", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "revoke-key", keyId }),
    });
    await refresh();
  }

  async function openPortal() {
    const res = await fetch("/api/billing/portal", { method: "POST" });
    const json = await res.json();
    if (json.url) window.location.href = json.url;
    else alert(json.error || "Billing portal unavailable");
  }

  if (error) return <p className="text-sm text-rose-300">{error}</p>;
  if (!data) return <p className="text-sm text-probe-muted">Loading workspace…</p>;

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-probe-border bg-probe-surface p-5">
        <div className="text-xs uppercase tracking-wider text-probe-accent">Workspace</div>
        <h1 className="mt-1 text-2xl font-semibold text-probe-ink">{data.workspace.name}</h1>
        <p className="text-xs text-probe-muted">
          {data.workspace.ownerEmail} · plan {data.workspace.plan} · mode {data.mode}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Usage label="Frames" value={data.usage.frames} />
        <Usage label="Decoder jobs" value={data.usage.decoderJobs} />
        <Usage label="Exports" value={data.usage.exports} />
        <Usage label="API requests" value={data.usage.apiRequests} />
      </div>

      <div className="rounded-2xl border border-probe-border bg-probe-surface p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-probe-ink">API keys</h2>
          <button type="button" onClick={createKey} className="rounded-lg bg-probe-accent px-3 py-1.5 text-xs font-semibold text-probe-bg">
            Generate key
          </button>
        </div>
        {secret && <p className="mt-2 font-mono text-xs text-amber-300">Copy now: {secret}</p>}
        <ul className="mt-3 space-y-2 text-xs">
          {data.apiKeys.map((k) => (
            <li key={k.id} className="flex items-center justify-between rounded-lg border border-probe-border px-3 py-2">
              <span className="font-mono">
                {k.name} · {k.prefix}… {k.revokedAt ? "(revoked)" : ""}
              </span>
              {!k.revokedAt && (
                <button type="button" onClick={() => revoke(k.id)} className="text-rose-300">
                  Revoke
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>

      <div className="rounded-2xl border border-probe-border bg-probe-surface p-5">
        <h2 className="text-sm font-semibold text-probe-ink">Forensic vault</h2>
        <ul className="mt-3 space-y-2 text-xs">
          {data.sessions.length === 0 && <li className="text-probe-muted">No saved sessions yet. Run /api/v1/spectral/decode to populate the vault.</li>}
          {data.sessions.map((s) => (
            <li key={s.id}>
              <a className="text-probe-accent underline" href={s.verifyPath}>
                {s.title}
              </a>{" "}
              · {s.kind} · {s.hash.slice(0, 16)}…
            </li>
          ))}
        </ul>
      </div>

      <button type="button" onClick={openPortal} className="rounded-lg border border-probe-border px-4 py-2 text-xs text-probe-ink">
        Open Stripe billing portal
      </button>
    </div>
  );
}

function Usage({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-2xl border border-probe-border bg-probe-surface p-4">
      <div className="text-[11px] uppercase tracking-wider text-probe-muted">{label}</div>
      <div className="mt-1 font-mono text-2xl text-probe-ink">{value}</div>
    </div>
  );
}
