import { test } from "node:test";
import assert from "node:assert/strict";
import {
  withAuditedMedia,
  type AuditedMediaAuthority,
} from "../src/media/adminAccess";
test("administrator access requires an audited short-lived MFA grant for exactly one version", async () => {
  const file = { owner: "account", file: "file", version: "one" };
  let revoked = 0;
  const valid = {
    permission: "media.read" as const,
    assurance: "aal2" as const,
    auditId: "event",
    file,
    keyGrant: "opaque",
    expiresAt: Date.now() + 60000,
  };
  const authority: AuditedMediaAuthority = {
    authorize: async () => valid,
    revoke: async () => {
      revoked++;
    },
  };
  await assert.rejects(
    withAuditedMedia(authority, file, "  ", async () => assert.fail()),
  );
  for (const change of [
    { auditId: "" },
    { assurance: "aal1" },
    { permission: "other" },
    { file: { ...file, owner: "other" } },
    { expiresAt: 0 },
    { expiresAt: Date.now() + 360000 },
  ]) {
    const invalid = {
      ...authority,
      authorize: async () => ({ ...valid, ...change }),
    } as AuditedMediaAuthority;
    await assert.rejects(
      withAuditedMedia(invalid, file, "support case", async () =>
        assert.fail(),
      ),
      /denied/,
    );
  }
  assert.equal(
    await withAuditedMedia(
      authority,
      file,
      "support case",
      async (grant) => grant,
    ),
    "opaque",
  );
  assert.equal(revoked, 7);
});
