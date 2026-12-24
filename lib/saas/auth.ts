import { resolveApiKey, ensureDemoWorkspace, saasMode, type Workspace } from "./store";

export function readApiKey(req: Request): string | null {
  const header = req.headers.get("authorization");
  if (header?.toLowerCase().startsWith("bearer ")) return header.slice(7).trim();
  return req.headers.get("x-api-key");
}

export function authenticateRequest(req: Request): { workspace: Workspace; demo: boolean } | { error: string; status: number } {
  const key = readApiKey(req);
  if (key) {
    const resolved = resolveApiKey(key);
    if (!resolved) return { error: "Invalid or revoked API key", status: 401 };
    return { workspace: resolved.workspace, demo: false };
  }
  if (saasMode() === "local") {
    return { workspace: ensureDemoWorkspace(), demo: true };
  }
  return { error: "API key required", status: 401 };
}
