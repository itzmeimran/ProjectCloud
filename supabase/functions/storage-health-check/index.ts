import {
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  ListObjectVersionsCommand,
  PutObjectCommand,
  S3Client,
} from "npm:@aws-sdk/client-s3@3.922.0";
import { developerPublicKey } from "./developer.ts";

const encode = new TextEncoder();
const decode = (value: string) =>
  Uint8Array.from(atob(value), (c) => c.charCodeAt(0));

function reply(status: number, result: Record<string, unknown>) {
  return Response.json(result, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

// The gateway checks the project JWT. Only the deploying developer can
// sign a run. The corresponding private key is never sent to Supabase.
async function authorized(req: Request) {
  if (!developerPublicKey || req.method !== "POST") return false;
  const expires = req.headers.get("x-check-expires") ?? "";
  const ttl = Number(expires) - Date.now();
  if (!/^\d{13}$/.test(expires) || ttl <= 0 || ttl > 300_000) return false;
  try {
    const key = await crypto.subtle.importKey(
      "raw", decode(developerPublicKey), "Ed25519", false, ["verify"],
    );
    const message = "storage-health-check:" + Deno.env.get("SUPABASE_URL") + ":" + expires;
    return await crypto.subtle.verify(
      "Ed25519", key, decode(req.headers.get("x-check-signature") ?? ""),
      encode.encode(message),
    );
  } catch {
    return false;
  }
}

const allowed = new Set([
  "AccessDenied", "InvalidAccessKeyId", "SignatureDoesNotMatch",
  "NoSuchBucket", "NoSuchKey", "NoSuchVersion", "InvalidRequest",
  "InvalidArgument", "AuthorizationHeaderMalformed", "SlowDown",
  "NotImplemented", "TimeoutError", "AbortError", "IntegrityMismatch",
  "UnexpectedVersion", "CleanupUnconfirmed", "MissingBody",
]);

function sanitized(error: unknown) {
  const name = error instanceof Error ? error.name : "";
  const status = (error as { $metadata?: { httpStatusCode?: number } })
    ?.$metadata?.httpStatusCode;
  return {
    code: allowed.has(name) ? name : "StorageError",
    status: typeof status === "number" ? status : undefined,
  };
}

function fail(code: string): never {
  throw new DOMException("Diagnostic failed", code);
}

// Handle an explicitly labelled value copied from the B2 console or dotenv.
function credential(name: "B2_KEY_ID" | "B2_APPLICATION_KEY") {
  const raw = Deno.env.get(name)?.trim();
  if (!raw) return;
  const label = name === "B2_KEY_ID"
    ? /^(?:B2_KEY_ID|key\s*id|application\s*key\s*id)\s*[:=]\s*/i
    : /^(?:B2_APPLICATION_KEY|application\s*key)\s*[:=]\s*/i;
  return raw.replace(label, "").replace(/^(["'])([\s\S]*)\1$/, "$2").trim();
}

async function probe() {
  const Bucket = Deno.env.get("B2_BUCKET_NAME");
  const region = Deno.env.get("B2_REGION");
  const endpoint = Deno.env.get("B2_ENDPOINT")?.replace(/\/$/, "");
  const accessKeyId = credential("B2_KEY_ID");
  const secretAccessKey = credential("B2_APPLICATION_KEY");
  if (!Bucket || !region || !endpoint || !accessKeyId || !secretAccessKey) {
    return reply(503, { ok: false, code: "MissingConfiguration" });
  }
  if (!/^[a-zA-Z0-9]+$/.test(accessKeyId)) return reply(503, { ok: false, code: "InvalidKeyIdFormatting" });
  if (/[\s"']/.test(secretAccessKey)) return reply(503, { ok: false, code: "InvalidApplicationKeyFormatting" });
  if (Bucket !== "project-cloud" || region !== "eu-central-003" ||
      endpoint !== "https://s3." + region + ".backblazeb2.com") {
    return reply(503, { ok: false, code: "UnexpectedTarget" });
  }
  const client = new S3Client({
    endpoint, region, forcePathStyle: true, maxAttempts: 1,
    credentials: { accessKeyId, secretAccessKey },
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
  const Key = "diagnostics/storage-health-check/" + crypto.randomUUID();
  const payload = encode.encode("Project Cloud storage connectivity check\n");
  const checks = {
    list: false, versionPreflight: false, upload: false, download: false,
    integrity: false, deletion: false, noVersionsOrMarkers: false,
  };
  const timeout = () => ({ abortSignal: AbortSignal.timeout(8000) });
  async function versions() {
    const result = await client.send(new ListObjectVersionsCommand({
      Bucket, Prefix: Key, MaxKeys: 10,
    }), timeout());
    if (result.IsTruncated) fail("UnexpectedVersion");
    return [...(result.Versions ?? []), ...(result.DeleteMarkers ?? [])]
      .filter((entry) => entry.Key === Key)
      .map((entry) => entry.VersionId || fail("UnexpectedVersion"));
  }

  let attempted = false;
  let uploadedId: string | undefined;
  let stage = "list";
  let failure, cleanupError;
  try {
    const listing = await client.send(new ListObjectsV2Command({
      Bucket, Prefix: Key, MaxKeys: 1,
    }), timeout());
    checks.list = true;
    stage = "versionPreflight";
    if (listing.Contents?.length || (await versions()).length) fail("UnexpectedVersion");
    checks.versionPreflight = true;
    stage = "upload";
    attempted = true;
    const put = await client.send(new PutObjectCommand({
      Bucket, Key, Body: payload, ContentType: "text/plain",
    }), timeout());
    uploadedId = put.VersionId;
    checks.upload = true;
    stage = "download";
    const get = await client.send(new GetObjectCommand({
      Bucket, Key, VersionId: uploadedId,
    }), timeout());
    if (!get.Body) fail("MissingBody");
    const bytes = await get.Body.transformToByteArray();
    checks.download = true;
    stage = "integrity";
    if (bytes.length !== payload.length ||
        !payload.every((byte, i) => bytes[i] === byte)) fail("IntegrityMismatch");
    checks.integrity = true;
  } catch (error) {
    failure = { stage, ...sanitized(error) };
  } finally {
    // A timed-out PUT may still have written a version. Never issue an
    // unversioned DELETE, which would only hide the object on B2.
    if (attempted) {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          if (attempt) await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
          const ids = uploadedId ? [uploadedId] : await versions();
          for (const VersionId of ids) {
            try {
              await client.send(new DeleteObjectCommand({ Bucket, Key, VersionId }), timeout());
              checks.deletion = true;
            } catch (error) {
              if (sanitized(error).code !== "NoSuchVersion") throw error;
            }
          }
          uploadedId = undefined;
          if ((await versions()).length || (attempt === 0 && !checks.deletion)) {
            fail("CleanupUnconfirmed");
          }
          checks.noVersionsOrMarkers = true;
          cleanupError = undefined;
          break;
        } catch (error) {
          cleanupError = sanitized(error);
        }
      }
    }
    client.destroy();
  }
  const ok = Object.values(checks).every(Boolean);
  return reply(ok ? 200 : 502, { ok, checks, failure, cleanupError });
}

Deno.serve(async (req) => {
  if (!(await authorized(req))) return reply(403, { ok: false });
  try {
    return await probe();
  } catch {
    return reply(500, { ok: false, code: "RuntimeError" });
  }
});

