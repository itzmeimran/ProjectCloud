import { delta } from "./android-delta.mjs";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join, basename, dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const api = "https://eoneamhdbajbgvetxdav.supabase.co/rest/v1/rpc/cloud_android_release";
const apikey = "sb_publishable_IHUmoI0nzAJMohXeug5a0w__kEKhWq2";
const prefix = "project-cloud/stable";

const sha256 = data => createHash("sha256").update(data).digest("hex");
const env = key => {
  assert(process.env[key], "Missing " + key);
  return process.env[key];
};
const json = file => JSON.parse(readFileSync(file, "utf8"));

// Only fixed messages may cross the admin API. Never return tool output or request details.
const adminErrors = new Map([
  ["Install the beta registry before staging beta builds", "The beta channel is unavailable. Check the registry migration before uploading."],
  ["Wrong application ID", "Select a Project Cloud APK (app.projectcloud.mobile)."],
  ["Expected ARM64 only", "Choose a compact ARM64-only APK."],
  ["APK predates the updater", "This APK predates in-app updates. Choose a stable release starting with 1.3.0 (build 5)."],
  ["Expected updater-enabled release build", "This APK lacks the release updater. Build it with npm run apk -- -Stable."],
  ["Expected one non-debug signing certificate", "Use the stable signing key. Debug or multiple signatures cannot be published."],
  ["Release registry denied check. Check the publisher, certificate and version code.", "Supabase declined staging. Check admin publisher registration, the signing key and the version code. Nothing was uploaded."],
  ["B2 transfer failed. Check bucket, region and application key permissions.", "Backblaze transfer failed. Check AWS CLI, network and bucket access."],
  ["Stored APK does not match the signed file", "Backblaze verification failed. The stored APK differs from the signed file."],
]);

export function manifest(config, badging, verification, data, notes) {
  const apk = badging.match(/^package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'/m);
  assert(apk && apk[1] === "app.projectcloud.mobile" && (!config || apk[1] === config.android.package), "Wrong application ID");
  assert((!config || Number(apk[2]) === config.android.versionCode) && Number(apk[2]) > 0 && Number(apk[2]) <= 2100000000, "Invalid version code");
  assert((!config || apk[3] === config.version) && /^\d{1,9}\.\d{1,9}\.\d{1,9}$/.test(apk[3]), "Invalid version");
  assert(/^native-code: 'arm64-v8a'\s*$/m.test(badging), "Expected ARM64 only");
  if (!config) assert(Number(apk[2]) >= 5, "APK predates the updater");
  assert(!badging.includes("application-debuggable") && badging.includes("android.permission.REQUEST_INSTALL_PACKAGES"), "Expected updater-enabled release build");
  const minSdk = Number(badging.match(/^sdkVersion:'(\d+)'/m)?.[1]);
  assert(minSdk > 0, "Missing minimum SDK");
  const signers = [...verification.matchAll(/^Signer #\d+ certificate SHA-256 digest: ([a-f0-9]{64})\s*$/gm)];
  assert(signers.length === 1 && !/Android Debug/i.test(verification), "Expected one non-debug signing certificate");
  assert(data.length > 0 && data.length <= 200 * 1024 * 1024, "Invalid APK size");
  assert(notes.length <= 1000, "Release notes must be 1000 characters or fewer");
  const release = {
    schema: 1, package: apk[1], version: apk[3], versionCode: Number(apk[2]), minSdk,
    bytes: data.length, sha256: sha256(data), certificate: signers[0][1], notes,
  };
  assert(Buffer.byteLength(JSON.stringify(release)) <= 16384);
  return release;
}


export function objectKey(release) {
  return (release.channel === "beta" ? "project-cloud/beta" : prefix) + "/" + release.versionCode + "/" + release.sha256 + "/ProjectCloud_v" + release.version + ".apk";
}

export async function publish(release, data, storage, stageOnly = false) {
  assert.equal(sha256(data), release.sha256);
  const payload = { ...release, origin: storage.origin };
  await storage.registry("check", payload);
  const key = objectKey(release);
  if (storage.previous) {
    try {
      const base = await storage.previous(release.channel);
      if (base && base.versionCode < release.versionCode) {
        const patch = delta(base.data, data);
        if (patch.length < data.length * 0.9) {
          const digest = sha256(patch);
          const path = key + "." + digest + ".delta";
          await storage.put(path, patch);
          assert.equal(await storage.downloadHash(path, patch.length), digest);
          payload.delta = { base: base.versionCode, bytes: patch.length, sha256: digest };
        }
      }
    } catch { console.warn("Delta unavailable. Publishing the full APK only."); }
  }
  await storage.put(key, data);
  assert.equal(await storage.downloadHash(key, data.length), release.sha256, "Stored APK does not match the signed file");
  if (!stageOnly) await storage.registry("publish", payload);
  return payload;
}

export function b2Origin(bucket, endpoint) {
  assert(/^[a-z0-9][a-z0-9-]{4,61}[a-z0-9]$/.test(bucket), "Invalid B2 bucket");
  const match = endpoint.match(/^(?:https:\/\/)?(s3\.([a-z0-9-]+)\.backblazeb2\.com)\/?$/);
  assert(match, "Invalid B2 S3 endpoint");
  return { origin: "https://" + bucket + "." + match[1], endpoint: "https://" + match[1], region: match[2] };
}

function b2() {
  const bucket = process.env.APK_B2_BUCKET || "project-cloud-apk";
  const { origin, endpoint, region } = b2Origin(bucket, process.env.APK_B2_ENDPOINT || "s3.eu-central-003.backblazeb2.com");
  assert.equal(origin, "https://project-cloud-apk.s3.eu-central-003.backblazeb2.com");
  const token = env("APK_PUBLISH_TOKEN");
  const keyId = env("APK_B2_KEY_ID");
  const secret = env("APK_B2_KEY");
  function transfer(args, options) {
    try {
      return execFileSync("aws", ["s3", "cp", ...args, "--only-show-errors",
        "--endpoint-url", endpoint, "--region", region], {
        ...options, timeout: 300000, windowsHide: true,
        env: { ...process.env, AWS_ACCESS_KEY_ID: keyId, AWS_SECRET_ACCESS_KEY: secret,
          AWS_SESSION_TOKEN: "", AWS_REQUEST_CHECKSUM_CALCULATION: "when_required",
          AWS_RESPONSE_CHECKSUM_VALIDATION: "when_required" },
      });
    } catch { throw Error("B2 transfer failed. Check bucket, region and application key permissions."); }
  }
  return {
    origin,
    async registry(op, payload) {
      if (payload.channel === "beta" && op === "check") {
        const result = await fetch(api.replace(/release$/, "beta"), {
          headers:{apikey},redirect:"error",signal:AbortSignal.timeout(15000)
        });
        assert(result.ok && (await result.json()).schema === 1, "Install the beta registry before staging beta builds");
      }
      const headers = { apikey, "Content-Type": "application/json" };
      if (process.env.APK_ADMIN_JWT) headers.Authorization = "Bearer " + process.env.APK_ADMIN_JWT;
      const response = await fetch(api, {
        method: "POST", headers, redirect: "error", signal: AbortSignal.timeout(20000),
        body: JSON.stringify({ op, secret: token, payload }),
      });
      assert(response.ok, "Release registry denied " + op + ". Check the publisher, certificate and version code.");
      const saved = await response.json();
      assert(saved?.sha256 === payload.sha256 && saved.versionCode === payload.versionCode);
    },
    async previous(channel) {
      const response = await fetch(api.replace(/release$/, channel === "beta" ? "beta" : "latest"),
        {headers:{apikey},redirect:"error",signal:AbortSignal.timeout(15000)});
      assert(response.ok);
      const base = await response.json();
      if (!base.versionCode) return null;
      assert(Number.isInteger(base.bytes) && base.bytes > 0 && base.bytes <= 209715200);
      const data = transfer(["s3://" + bucket + "/" + objectKey(base), "-"], {maxBuffer:base.bytes+65536});
      assert.equal(sha256(data),base.sha256);
      return {data,versionCode:base.versionCode};
    },
    put(key, data) {
      transfer(["-", "s3://" + bucket + "/" + key, "--content-type", "application/vnd.android.package-archive",
        "--cache-control", "private,no-store"], {input: data});
    },
    downloadHash(key, bytes) {
      return sha256(transfer(["s3://" + bucket + "/" + key, "-"], {maxBuffer: bytes + 65536}));
    },
  };
}

async function main() {
  const stage = process.argv[3] === "--admin-stage";
  const check = process.argv[3] === "--admin-check";
  const file = resolve(process.argv[2]);
  const config = stage || check ? null : json("app.json").expo;
  if (config) {
    const lock = json("package-lock.json");
    for (const pkg of [json("package.json"), lock, lock.packages[""]]) assert.equal(pkg.version, config.version);
    assert.equal(basename(file), "ProjectCloud_v" + config.version + ".apk");
  } else if (stage) {
    env("APK_ADMIN_JWT");
  }
  const tools = env("ANDROID_BUILD_TOOLS");
  const badging = execFileSync(join(tools, "aapt"), ["dump", "badging", file], {encoding:"utf8"});
  const cert = execFileSync("java", ["-jar", join(tools, "lib/apksigner.jar"), "verify", "--print-certs", file], {encoding:"utf8"});
  const data = readFileSync(file);
  const release = manifest(config, badging, cert, data, (process.env.RELEASE_NOTES || "").trim());
  const channel = process.env.APK_CHANNEL || "stable";
  assert(["stable","beta"].includes(channel));
  if (channel === "beta") release.channel = channel;
  if (check) {
    console.log(JSON.stringify({ release }));
    return;
  }
  if (stage) {
    const upload = await publish(release, data, b2(), true);
    console.log(JSON.stringify({ release: upload }));
    return;
  }
  writeFileSync(join(dirname(file), "latest.json"), JSON.stringify(release));
  writeFileSync(file + ".sha256", release.sha256 + "  " + basename(file) + "\n");
  console.log("Verified", release.version, "build", release.versionCode, "SHA-256", release.sha256);
  if (process.argv[3] === "--publish") {
    const live = await publish(release, data, b2());
    console.log("Published", objectKey(live));
    if (process.env.GITHUB_STEP_SUMMARY)
      writeFileSync(process.env.GITHUB_STEP_SUMMARY, "Published to private Backblaze storage. Use the ProjectCloud-stable artifact for first installs.\n\nSHA-256 " + release.sha256 + "\n", {flag:"a"});
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { await main(); }
  catch (error) {
    if (!["--admin-check", "--admin-stage"].includes(process.argv[3])) throw error;
    const message = adminErrors.get(error.message) || (error.code === "ENOENT"
      ? "Check that Java and the Android SDK build tools are installed."
      : "Unable to verify the APK. Check the file, its signature and the server tools.");
    console.log(JSON.stringify({ error: message }));
    process.exitCode = 1;
  }
}
