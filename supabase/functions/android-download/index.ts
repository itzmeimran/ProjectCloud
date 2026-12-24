import { S3Client, GetObjectCommand } from "npm:@aws-sdk/client-s3@3.922.0";
import { getSignedUrl } from "npm:@aws-sdk/s3-request-presigner@3.922.0";
import { storageActor } from "../cloud-storage/actor.ts";

const client = new S3Client({
  region: "eu-central-003", endpoint: "https://s3.eu-central-003.backblazeb2.com",
  forcePathStyle: true, requestChecksumCalculation: "WHEN_REQUIRED", responseChecksumValidation: "WHEN_REQUIRED",
  credentials: { accessKeyId: Deno.env.get("APK_READ_KEY_ID")!, secretAccessKey: Deno.env.get("APK_READ_KEY")! },
});
const reply = (status: number, data: object) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

// Only sign the live APK. The caller never supplies a bucket, object key or URL.
Deno.serve(async request => {
  if (request.method !== "POST") return reply(405, {});
  const base = Deno.env.get("SUPABASE_URL")!;
  const apikey = Deno.env.get("SUPABASE_ANON_KEY")!;
  const bearer = request.headers.get("authorization")?.match(/^Bearer (.+)$/i);
  if (!bearer) return reply(401, {});
  try {
    await storageActor(base, apikey, bearer[1]);
  } catch { return reply(403, {}); }
  try {
    const response = await fetch(base + "/rest/v1/rpc/cloud_android_latest", {
      headers: { apikey, Authorization: bearer[0] }, redirect: "error", signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw Error("Registry unavailable");
    const { versionCode, sha256, version } = await response.json();
    if (!Number.isSafeInteger(versionCode) || versionCode < 1 || !/^[a-f0-9]{64}$/.test(sha256) ||
        !/^\d+\.\d+\.\d+$/.test(version)) return reply(404, {});
    const Key = `project-cloud/stable/${versionCode}/${sha256}/ProjectCloud_v${version}.apk`;
    const url = await getSignedUrl(client, new GetObjectCommand({ Bucket: "project-cloud-apk", Key }), { expiresIn: 300 });
    return reply(200, { versionCode, url });
  } catch { return reply(503, {}); }
});
