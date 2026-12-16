import assert from "node:assert/strict";
import { S3Client } from "npm:@aws-sdk/client-s3@3.922.0";
import { cleanup, purgeVersion } from "../../supabase/functions/cloud-storage/b2.ts";

Deno.test("B2 cleanup and version purge use exact legacy and user object keys", async () => {
  const owner = crypto.randomUUID();
  const file = crypto.randomUUID();
  const thumbnail = `users/${owner}/thumbnails/${file}.enc`;
  const original = S3Client.prototype.send;
  let key = "";
  let versions = new Set<string>();
  const send = async (command: { constructor: { name: string }; input: Record<string, string> }) => {
    const input = command.input;
    assert.equal(input.Bucket, "project-cloud");
    assert.equal(input.Prefix ?? input.Key, key);
    switch (command.constructor.name) {
      case "ListMultipartUploadsCommand": return { Uploads: [] };
      case "ListObjectVersionsCommand": return { Versions: [
        ...Array.from(versions, VersionId => ({ Key: key, VersionId })),
        { Key: key + "-other", VersionId: "neighbor" },
      ] };
      case "DeleteObjectCommand":
        assert.ok(versions.delete(input.VersionId));
        return {};
      default: throw Error("Unexpected provider operation");
    }
  };
  S3Client.prototype.send = send as typeof original;
  try {
    for (key of [`uploads/${file}`, `users/${owner}/objects/${file}`]) {
      versions = new Set(["first", "second"]);
      await purgeVersion(key, "second");
      assert.deepEqual([...versions], ["first"]);
      await cleanup(key);
      assert.equal(versions.size, 0);
    }
    await assert.rejects(purgeVersion(thumbnail, "second"), /Invalid deletion receipt/);
    await assert.rejects(cleanup(`users/${owner}/objects/`), /Invalid locator/);
    key = thumbnail;
    versions.add("thumb");
    await cleanup(key);
    assert.equal(versions.size, 0);
  } finally {
    S3Client.prototype.send = original;
  }
});
