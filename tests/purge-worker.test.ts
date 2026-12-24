import { test, mock } from "node:test";
import assert from "node:assert/strict";
import Module, { createRequire } from "node:module";

test("hosted worker only releases a claimed file after successful provider cleanup", async () => {
  const loader = Module as unknown as {
    _load: (name: string, ...args: unknown[]) => unknown;
  };
  const original = loader._load;
  const claim = {
    subject: crypto.randomUUID(),
    file_id: crypto.randomUUID(),
    locator: "uploads/" + crypto.randomUUID(),
    receipt: "v1",
  };
  const calls: string[] = [];
  let fail = true;
  let vaultDue = false;
  mock.method(
    loader,
    "_load",
    function (this: unknown, name: string, ...rest: unknown[]) {
      if (name === "./b2.ts")
        return {
          cleanup: async (key: string) => {
            assert.equal(key, claim.subject + "/.projectcloud/vault/" + claim.file_id + ".enc");
            calls.push("vault cleanup");
            if (fail) throw Error("provider unavailable");
          },
          purgeVersion: async (key: string, receipt: string) => {
            assert.equal(receipt, claim.receipt);
            assert.equal(key, claim.locator);
            calls.push("cleanup");
            if (fail) throw Error("provider unavailable");
          },
        };
      return original.call(this, name, ...rest);
    },
  );
  try {
    const load = createRequire(__filename);
    const { worker, runJob } = load("../supabase/functions/cloud-storage/jobs.ts");
    const { signJob } = load(
      "../supabase/functions/cloud-storage/workerAuth.ts",
    );
    const tx = async (sql: TemplateStringsArray, ...params: unknown[]) => {
      const q = sql.join("?");
      if (q.includes("set cleanup_after=now()")) {
        assert.match(q, /where deleted and cleanup_after<=now\(\)/);
        return vaultDue ? [{ user_id: claim.subject, id: claim.file_id }] : [];
      }
      if (q.includes("set cleanup_after=null")) {
        assert.deepEqual(params, [claim.subject, claim.file_id]);
        calls.push("vault finish");
      }
      if (q.includes("claim_library_purge")) return [claim];
      if (q.includes("finish_library_purge")) {
        assert.deepEqual(params, [
          claim.subject,
          claim.file_id,
          claim.locator,
          claim.receipt,
        ]);
        calls.push("finish");
      }
      return [];
    };
    const db = { begin: (fn: (arg: typeof tx) => unknown) => fn(tx) };
    const roots = { fixture: Buffer.alloc(32, 1).toString("base64") };
    async function run(valid = true) {
      const body = JSON.stringify({
        op: "claim",
        time: Date.now(),
        nonce: crypto.randomUUID(),
      });
      const signature = valid ? await signJob(roots.fixture, body) : "invalid";
      return worker(
        db,
        roots,
        "fixture",
        new Request("https://fixture.invalid", {
          method: "POST",
          headers: { "x-worker": signature },
          body,
        }),
      );
    }
    await assert.rejects(run(false), /Denied/);
    await assert.rejects(run(), /Hosted jobs only/);
    assert.deepEqual(calls, []);
    const claimJob = () => runJob(db, roots, "fixture", { op: "claim" });
    await assert.rejects(claimJob(), /provider unavailable/);
    assert.deepEqual(calls, ["cleanup"]);
    fail = false;
    await claimJob();
    assert.deepEqual(calls, ["cleanup", "cleanup", "finish"]);
    vaultDue = fail = true;
    await assert.rejects(claimJob(), /provider unavailable/);
    assert.equal(calls.at(-1), "vault cleanup");
    fail = false;
    await claimJob();
    assert.deepEqual(calls.slice(3), ["vault cleanup", "vault cleanup", "vault finish"]);
  } finally {
    mock.restoreAll();
  }
});
