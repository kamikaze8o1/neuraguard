import type { Metadata } from "next";
import { getSessionByHash } from "@/lib/saas/store";

export const metadata: Metadata = { title: "Verify evidence" };

export default async function VerifyPage({ params }: { params: Promise<{ hash: string }> }) {
  const { hash } = await params;
  const session = getSessionByHash(hash);
  return (
    <div className="side-probe bg-probe-gradient min-h-full">
      <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
        <p className="text-xs font-semibold uppercase tracking-widest text-probe-accent">Forensic verification</p>
        <h1 className="mt-2 text-3xl font-semibold text-probe-ink">Evidence {hash.slice(0, 16)}…</h1>
        {!session || !session.sharePublic ? (
          <p className="mt-4 text-sm text-probe-muted">No public evidence record matches this hash.</p>
        ) : (
          <pre className="mt-6 overflow-auto rounded-2xl border border-probe-border bg-probe-surface p-4 text-xs text-probe-ink">
            {JSON.stringify(
              {
                hash: session.hash,
                title: session.title,
                kind: session.kind,
                createdAt: session.createdAt,
                payload: session.payload,
                verified: true,
              },
              null,
              2
            )}
          </pre>
        )}
      </div>
    </div>
  );
}
