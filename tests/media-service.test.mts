import { strict as assert } from "node:assert";
import { mediaRequest, thumbnailBudget } from "../supabase/functions/cloud-storage/media.ts";
import { encode } from "../supabase/functions/cloud-storage/format.mjs";

Deno.test(
  "derivative authorization, budget, lost completion response and immutable read",
  async () => {
    const owner = crypto.randomUUID();
    const item = crypto.randomUUID();
    const viewer = crypto.randomUUID();
    const original = {
      user_id: owner,
      version_id: item,
      verified_version: "source-v1",
    };
    const roots = { test: encode(crypto.getRandomValues(new Uint8Array(32))) };
    let row: Record<string, unknown> | undefined;
    let bytes = 0;
    let completed = false;
    let reserved = 0;
    let commits = 0;
    let limit = 0;
    const sql = async (strings: TemplateStringsArray, ...args: unknown[]) => {
      const q = strings.join("?").trim();
      if (q.startsWith("select * from cloud_private.media_derivatives"))
        return row ? [row] : [];
      if (q.includes("advisory")) return [];
      if (q.includes("media_usage")) return [{ physical_bytes: 0 }];
      if (q.includes("settings")) return [{}];
      if (q.startsWith("insert into")) {
        reserved++;
        const [
          id,
          account,
          file,
          version,
          total,
          stored,
          width,
          height,
          mime,
          key,
          wrapped,
        ] = args;
        bytes = Number(stored);
        row = {
          id,
          owner_id: account,
          item_id: file,
          source_version: version,
          logical_bytes: total,
          stored_bytes: stored,
          width,
          height,
          mime,
          encryption_ref: key,
          wrapped,
          status: "reserved",
          object_key: owner + "/.projectcloud/thumbnails/" + id + ".enc",
        };
        return [row];
      }
      if (q.includes("set multipart_id")) {
        row!.multipart_id = args[0];
        return [];
      }
      if (q.includes("set provider_version")) {
        row!.provider_version = args[0];
        row!.status = "ready";
        return [];
      }
      throw Error(q);
    };
    const provider = {
      existing: async () => (completed ? "v1" : null),
      initiate: async () => "upload",
      signPart: async () => "synthetic-put",
      parts: async () => [{ PartNumber: 1, Size: bytes, ETag: "tag" }],
      complete: async () => {
        commits++;
        completed = true;
        throw Error("lost reply");
      },
      signRead: async (_key: string, version: string, ttl: number) => {
        assert.equal(version, "v1");
        assert.equal(ttl, 12);
        return "synthetic-get";
      },
    };
    function invoke(
      subject: string,
      action: string,
      fields: Record<string, unknown> = {},
    ) {
      return mediaRequest(
        sql as unknown as Parameters<typeof mediaRequest>[0],
        subject,
        original,
        { action, ...fields },
        12,
        roots,
        "test",
        provider as unknown as Parameters<typeof mediaRequest>[7],
        limit,
      );
    }
    const image = { width: 512, height: 320, total: 12345, mime: "image/webp" };
    await assert.rejects(invoke(owner, "thumbnailReserve", {...image, total:32769}), /too large/);
    await assert.rejects(invoke(owner, "thumbnailReserve", {...image, mime:"image/svg+xml"}), /format/);
    await assert.rejects(invoke(viewer, "thumbnailReserve", image), /Owner/);
    await assert.rejects(invoke(owner, "thumbnailReserve", image), /Budget/);
    limit = 100000;
    const first = await invoke(owner, "thumbnailReserve", image);
    assert.ok("dek" in first);
    assert.equal(first.mime, "image/webp");
    assert.equal(first.url, "synthetic-put");
    assert.deepEqual(await invoke(viewer, "thumbnailRead"), { missing: true });
    await assert.rejects(
      invoke(owner, "thumbnailFinish", { ticket: first.version }),
      /lost reply/,
    );
    assert.deepEqual(await invoke(owner, "thumbnailReserve", image), {
      ready: true,
    });
    const read = await invoke(viewer, "thumbnailRead");
    assert.ok("dek" in read);
    assert.equal(read.dek, first.dek);
    assert.equal(read.url, "synthetic-get");
    assert.equal(commits, 1);
    assert.equal(reserved, 1);
  },
);

Deno.test("thumbnail cap is project scoped and supports shutdown", () => {
  const project = "https://eoneamhdbajbgvetxdav.supabase.co";
  const key = "CLOUD_THUMBNAIL_BUDGET_BYTES";
  const saved = Deno.env.get(key);
  try {
    Deno.env.delete(key);
    assert.equal(thumbnailBudget(project), 104857600);
    assert.equal(thumbnailBudget("https://example.invalid"), 0);
    for (const invalid of ["0", "-1", "1.1", "NaN", "Infinity"])
      assert.equal(thumbnailBudget(project, invalid), 0);
    assert.equal(thumbnailBudget(project, "2048"), 2048);
  } finally {
    if (saved !== undefined) Deno.env.set(key, saved);
  }
});
