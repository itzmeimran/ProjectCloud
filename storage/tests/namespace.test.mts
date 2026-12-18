import assert from "node:assert/strict";
import { S3Client } from "npm:@aws-sdk/client-s3@3.922.0";
import { cleanup, copyPath, purgeVersion } from "../../supabase/functions/cloud-storage/b2.ts";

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
    for (key of [`uploads/${file}`, `users/${owner}/objects/${file}`, `users/${owner}/files/${file}.enc`]) {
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

Deno.test("Mirrored rename copies the pinned source and recovers the same destination version on retry", async () => {
  const owner = crypto.randomUUID();
  const job = { id: crypto.randomUUID(), item_id: crypto.randomUUID(), owner_id: owner, kind: "file" as const,
    source: owner + "/Summer #1/été.jpg", destination: owner + "/Trips/Day 2/cover.jpg",
    receipt: "source-version", bytes: 1234 };
  let copies = 0;
  const original = S3Client.prototype.send;
  S3Client.prototype.send = (async (command: { constructor: { name: string }; input: Record<string, unknown> }) => {
    assert.equal(command.input.Key,job.destination);
    if (command.constructor.name === "HeadObjectCommand") {
      if (!copies) throw Object.assign(new Error("Missing"), { $metadata: {httpStatusCode:404} });
      return {Metadata:{"path-job":job.id},ContentLength:1234,VersionId:"verified-copy"};
    }
    assert.equal(command.constructor.name,"CopyObjectCommand");
    assert.equal(command.input.CopySource,"project-cloud/"+owner+"/Summer%20%231/%C3%A9t%C3%A9.jpg?versionId=source-version");
    copies++;
    return {};
  }) as typeof original;
  try {
    const result = await copyPath(job,false);
    assert.deepEqual(result,{done:true,version:"verified-copy"});
    assert.deepEqual(await copyPath(job,false),result);
    assert.equal(copies,1);
    await assert.rejects(copyPath({...job,source:crypto.randomUUID()+"/cover.jpg"},false),/Invalid source path/);
    await assert.rejects(copyPath({...job,destination:crypto.randomUUID()+"/cover.jpg"},false),/Invalid bucket path/);
  } finally {
    S3Client.prototype.send = original;
  }
});
