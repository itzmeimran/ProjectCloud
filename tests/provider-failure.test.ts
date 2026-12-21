import test from "node:test";
import assert from "node:assert/strict";
import { ProviderFailure, providerFailure } from "../supabase/functions/cloud-storage/providerFailure";

test("only explicit provider cap errors indicate a limit", () => {
  assert.equal(new ProviderFailure(403, '{"code":"download_cap_exceeded"}').message, "storage_limit");
  assert.equal(new ProviderFailure(403, "<Message>Usage cap exceeded.</Message>").message, "storage_limit");
  assert.equal(providerFailure({ $metadata: { httpStatusCode: 403 }, name: "AccessDenied" })?.message, "storage_provider");
  assert.equal(providerFailure({ $metadata: { httpStatusCode: 503 }, message: "private URL" })?.message, "storage_provider");
  assert.equal(providerFailure(new Error("Denied")), undefined);
  assert.equal(providerFailure({ $metadata: { httpStatusCode: 404 } }), undefined);
});
