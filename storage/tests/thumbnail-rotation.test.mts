import assert from "node:assert/strict";
import type postgres from "npm:postgres@3.4.7";
import { worker, runJob } from "../../supabase/functions/cloud-storage/jobs.ts";
import { signJob } from "../../supabase/functions/cloud-storage/workerAuth.ts";
import { encode, generate, layout, open, seal } from "../../supabase/functions/cloud-storage/format.mjs";

Deno.test("maintenance rewraps one idle thumbnail without changing its file key", async () => {
  const roots = { old: encode(crypto.getRandomValues(new Uint8Array(32))),
    current: encode(crypto.getRandomValues(new Uint8Array(32))) };
  const format = layout(crypto.randomUUID(), crypto.randomUUID(), 8192, 5242880, 65536);
  const key = await generate();
  const row = { id: format.version, owner_id: format.owner, logical_bytes: format.total,
    wrapped: await seal(roots.old, "old", format, key), encryption_ref: "old" };
  async function query(strings: TemplateStringsArray, ...values: string[]) {
    const sql = strings.join("?");
    if (sql.includes("pg_try_advisory_xact_lock")) return [{ acquired: true }];
    if (sql.includes("select id, owner_id, logical_bytes")) return row.encryption_ref === "old" ? [row] : [];
    if (sql.includes("set wrapped=?")) {
      assert.deepEqual(values.slice(1), ["current",row.id,"old"]);
      row.wrapped = values[0];
      row.encryption_ref = values[1];
    }
    return [];
  }
  const db = { begin: (run: (tx: typeof query) => unknown) => run(query) } as unknown as postgres.Sql;
  async function claim() {
    const body = JSON.stringify({op:"claim", nonce:crypto.randomUUID(), time:Date.now()});
    await assert.rejects(worker(db, roots, "current", new Request("https://fixture.invalid", { method:"POST",
      headers:{"x-worker":await signJob(roots.current, body)},body })), /Hosted jobs only/);
    return runJob(db,roots,"current",{op:"claim"});
  }
  assert.deepEqual(await claim(), {rotated:true});
  assert.deepEqual(await claim(), {idle:true});
  const recovered = await open(roots.current, row.encryption_ref, format, row.wrapped);
  assert.deepEqual(await crypto.subtle.exportKey("raw", recovered), await crypto.subtle.exportKey("raw", key));
});
