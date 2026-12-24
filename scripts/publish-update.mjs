import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join, basename, dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const origin = "https://apk.myfitdesk.app";
const prefix = "project-cloud/stable";
const pointer = prefix + "/latest.json";
const sha256 = data => createHash("sha256").update(data).digest("hex");
const env = key => {
  assert(process.env[key], "Missing " + key);
  return process.env[key];
};
const json = file => JSON.parse(readFileSync(file, "utf8"));

export function manifest(config, badging, verification, data, notes) {
  const apk = badging.match(/^package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'/m);
  assert(apk && apk[1] === "app.projectcloud.mobile" && apk[1] === config.android.package, "Wrong application ID");
  assert(Number(apk[2]) === config.android.versionCode && Number(apk[2]) > 0 && Number(apk[2]) <= 2100000000, "Invalid version code");
  assert(apk[3] === config.version && /^\d{1,9}\.\d{1,9}\.\d{1,9}$/.test(apk[3]), "Invalid version");
  assert(/^native-code: 'arm64-v8a'\s*$/m.test(badging), "Expected ARM64 only");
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

export async function publish(release, data, storage) {
  const previous = await storage.readPointer();
  if (previous) {
    assert(previous.schema === 1 && previous.package === release.package, "Unexpected current manifest");
    assert(previous.certificate === release.certificate, "Signing certificate changed");
    assert(Number.isSafeInteger(previous.versionCode) && previous.versionCode < release.versionCode, "Increase versionCode before publishing");
  }
  assert.equal(sha256(data), release.sha256);
  const key = prefix + "/" + release.versionCode + "/ProjectCloud_v" + release.version + ".apk";
  await storage.put(key, data, "application/vnd.android.package-archive", "public,max-age=31536000,immutable");
  assert.equal(await storage.publicHash(key), release.sha256, "Public APK does not match the signed file");
  const body = Buffer.from(JSON.stringify(release));
  await storage.put(pointer, body, "application/json", "no-store,max-age=0");
  assert.equal(await storage.publicHash(pointer), sha256(body), "Feed published but public copy differs. Check CDN caching.");
  return origin + "/" + key;
}

function r2() {
  assert.equal(env("APK_PUBLIC_BASE_URL").replace(/\/$/, ""), origin);
  const account = env("R2_ACCOUNT_ID");
  assert(/^[a-f0-9]{32}$/.test(account));
  const bucket = env("R2_BUCKET_NAME");
  const endpoint = "https://" + account + ".r2.cloudflarestorage.com";
  const aws = (args, input) => execFileSync("aws", [...args, "--endpoint-url", endpoint, "--region", "auto"], {input, encoding: "utf8"});
  const uri = key => "s3://" + bucket + "/" + key;
  return {
    readPointer() {
      // A failed authenticated read must never be mistaken for first publication.
      const objects = JSON.parse(aws(["s3api", "list-objects-v2", "--bucket", bucket, "--prefix", pointer, "--output", "json"]));
      if (!objects.Contents?.some(item => item.Key === pointer)) return null;
      return JSON.parse(aws(["s3", "cp", uri(pointer), "-", "--only-show-errors"]));
    },
    put(key, data, type, cache) {
      aws(["s3", "cp", "-", uri(key), "--content-type", type, "--cache-control", cache, "--only-show-errors"], data);
    },
    async publicHash(key) {
      for (let attempt = 1; ; attempt++) {
        try {
          const response = await fetch(origin + "/" + key, { redirect: "error", signal: AbortSignal.timeout(120000) });
          assert.equal(response.status, 200, "Public download failed for " + key);
          const hash = createHash("sha256");
          for await (const chunk of response.body) hash.update(chunk);
          return hash.digest("hex");
        } catch (error) {
          if (attempt >= 4) throw error;
          await new Promise(resolve => setTimeout(resolve, attempt * 2000));
        }
      }
    },
  };
}

async function main() {
  const config = json("app.json").expo;
  const lock = json("package-lock.json");
  for (const pkg of [json("package.json"), lock, lock.packages[""]]) assert.equal(pkg.version, config.version);
  const file = resolve(process.argv[2]);
  assert.equal(basename(file), "ProjectCloud_v" + config.version + ".apk");
  const tools = env("ANDROID_BUILD_TOOLS");
  const badging = execFileSync(join(tools, "aapt"), ["dump", "badging", file], {encoding:"utf8"});
  const cert = execFileSync("java", ["-jar", join(tools, "lib/apksigner.jar"), "verify", "--print-certs", file], {encoding:"utf8"});
  const data = readFileSync(file);
  const release = manifest(config, badging, cert, data, (process.env.RELEASE_NOTES || "").trim());
  writeFileSync(join(dirname(file), "latest.json"), JSON.stringify(release));
  writeFileSync(file + ".sha256", release.sha256 + "  " + basename(file) + "\n");
  console.log("Verified", release.version, "build", release.versionCode, "SHA-256", release.sha256);
  if (process.argv[3] === "--publish") {
    const url = await publish(release, data, r2());
    console.log("Published", url);
    if (process.env.GITHUB_STEP_SUMMARY)
      writeFileSync(process.env.GITHUB_STEP_SUMMARY, "[Download the signed APK](" + url + ")\n\nSHA-256 " + release.sha256 + "\n", {flag:"a"});
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
