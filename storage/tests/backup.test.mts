import assert from "node:assert/strict";
import test from "node:test";
import { backupTarget } from "../../supabase/functions/cloud-storage/backup.ts";

const id = "00000000-0000-0000-0000-000000000001";
async function target(...responses: object[][]) {
  // The first statement takes the per-owner lock.
  const replies = [[], ...responses];
  const tx = async () => replies.shift() ?? assert.fail("unexpected query");
  return backupTarget(tx as unknown as Parameters<typeof backupTarget>[0], "owner", id, "photo.jpg", 100, "0".repeat(64));
}
test("A reservation retry reuses its assigned name", async () => {
  assert.deepEqual(await target([{ filename: "saved.jpg" }]), { name: "saved.jpg" });
});
test("A verified match reuses its identity, a pending match must wait", async () => {
  const match = { id: "verified", parent_id: null, name: "other.jpg", kind: "image" };
  assert.deepEqual(await target([], [match]), { existing: "verified", parent: null, name: "other.jpg", kind: "image" });
  assert.deepEqual(await target([], [], [{ pending: true }]), { pending: true });
});
test("Different content with a colliding filename keeps both versions", async () => {
  assert.deepEqual(await target([], [], [{ taken: true }]), { name: "photo (" + id + ").jpg" });
  assert.deepEqual(await target([], [], [{ taken: false }]), { name: "photo.jpg" });
});
