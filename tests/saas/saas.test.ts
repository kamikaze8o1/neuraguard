import assert from "node:assert/strict";
import { describe, it, beforeEach } from "node:test";
import { hmacSha256Hex, verifyStripeSignature } from "../../lib/saas/crypto";
import {
  consumeQuota,
  createApiKey,
  createWorkspace,
  getSessionForWorkspace,
  resetSaasStore,
  resolveApiKey,
  saveSession,
  setWorkspacePlan,
} from "../../lib/saas/store";

describe("saas tenant controls", () => {
  beforeEach(() => resetSaasStore());

  it("isolates API keys and sessions by workspace", () => {
    const a = createWorkspace("Alpha", "a@example.com", "free");
    const b = createWorkspace("Beta", "b@example.com", "free");
    const keyA = createApiKey(a.id, "a-key");
    const keyB = createApiKey(b.id, "b-key");
    assert.equal(resolveApiKey(keyA.secret)?.workspace.id, a.id);
    assert.equal(resolveApiKey(keyB.secret)?.workspace.id, b.id);
    assert.equal(resolveApiKey("ngk_not_a_real_key"), null);

    const session = saveSession({
      workspaceId: a.id,
      title: "alpha evidence",
      hash: "abc123",
      kind: "decode",
      payload: { ok: true },
      sharePublic: false,
    });
    assert.ok(getSessionForWorkspace(a.id, session.id));
    assert.equal(getSessionForWorkspace(b.id, session.id), null);
  });

  it("enforces plan quotas", () => {
    const ws = createWorkspace("Quota", "q@example.com", "free");
    const first = consumeQuota(ws.id, "decoderJobs", 40);
    assert.equal(first.ok, true);
    const overflow = consumeQuota(ws.id, "decoderJobs", 1);
    assert.equal(overflow.ok, false);
    setWorkspacePlan(ws.id, "pro");
    const afterUpgrade = consumeQuota(ws.id, "decoderJobs", 1);
    assert.equal(afterUpgrade.ok, true);
  });

  it("verifies Stripe webhook signatures and rejects tampering", async () => {
    const secret = "whsec_test_secret";
    const payload = JSON.stringify({ type: "checkout.session.completed" });
    const t = Math.floor(Date.now() / 1000);
    const v1 = await hmacSha256Hex(secret, `${t}.${payload}`);
    const header = `t=${t},v1=${v1}`;
    assert.equal(await verifyStripeSignature(payload, header, secret), true);
    assert.equal(await verifyStripeSignature(payload + "x", header, secret), false);
    assert.equal(await verifyStripeSignature(payload, `t=${t},v1=deadbeef`, secret), false);
  });
});
