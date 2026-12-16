import type { MediaIdentity } from "./derivatives";

export interface AuditedMediaAuthority {
  // The server must evaluate permissions, MFA and the key policy and durably audit each request.
  authorize(
    file: MediaIdentity,
    reason: string,
  ): Promise<{
    permission: "media.read";
    assurance: "aal2";
    auditId: string;
    file: MediaIdentity;
    keyGrant: string;
    expiresAt: number;
  }>;
  revoke(keyGrant: string): Promise<void>;
}

// Only opaque capabilities cross this boundary. No administrative authority is registered by default.
export async function withAuditedMedia<T>(
  authority: AuditedMediaAuthority,
  file: MediaIdentity,
  reason: string,
  view: (grant: string, expiresAt: number, signal: AbortSignal) => Promise<T>,
) {
  const purpose = reason.trim();
  if (!purpose || purpose.length > 500)
    throw Error("An access reason is required.");
  const access = await authority.authorize(file, purpose);
  const ttl = access.expiresAt - Date.now();
  const abort = new AbortController();
  const timer = setTimeout(
    () => abort.abort(),
    Math.max(0, Math.min(ttl, 180000)),
  );
  try {
    if (
      access.permission !== "media.read" ||
      access.assurance !== "aal2" ||
      !access.auditId?.trim() ||
      !access.keyGrant ||
      !Number.isFinite(ttl) ||
      ttl <= 0 ||
      ttl > 180000 ||
      access.file.owner !== file.owner ||
      access.file.file !== file.file ||
      access.file.version !== file.version
    )
      throw Error("Administrative access denied.");
    const result = await view(access.keyGrant, access.expiresAt, abort.signal);
    if (abort.signal.aborted || Date.now() >= access.expiresAt)
      throw Error("Access expired.");
    return result;
  } finally {
    clearTimeout(timer);
    abort.abort();
    if (access.keyGrant) await authority.revoke(access.keyGrant);
  }
}
