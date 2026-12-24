import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { manifest, publish } from "../scripts/publish-update.mjs";

const config = { version: "1.3.0", android: { package: "app.projectcloud.mobile", versionCode: 5 } };
const badging = `package: name='app.projectcloud.mobile' versionCode='5' versionName='1.3.0'
sdkVersion:'24'
uses-permission: name='android.permission.REQUEST_INSTALL_PACKAGES'
native-code: 'arm64-v8a'`;
const cert = "Signer #1 certificate SHA-256 digest: " + "a".repeat(64);
const data = Buffer.from("APK");
const release = manifest(config, badging, cert, data, "What's new");
const apk = "project-cloud/stable/5/ProjectCloud_v1.3.0.apk";
const feed = "project-cloud/stable/latest.json";

function bucket(previous) {
  const files = new Map();
  return {
    files,
    readPointer: () => previous,
    put: (key, value) => files.set(key, value),
    publicHash: key => createHash("sha256").update(files.get(key)).digest("hex"),
  };
}

test("publisher rejects wrong package, missing updater, incorrect version or debug signing", () => {
  for (const invalid of ["app.projectcloud.mobile", "REQUEST_INSTALL_PACKAGES", "1.3.0", "arm64-v8a"]) {
    assert.throws(() => manifest(config, badging.replace(invalid, "other"), cert, data, ""));
  }
  assert.throws(() => manifest(config, badging, "CN=Android Debug\n" + cert, data, ""));
});

test("publishes the stable pointer only after public APK verification", async () => {
  const storage = bucket();
  const url = await publish(release, data, storage);
  assert.equal(url, "https://apk.myfitdesk.app/" + apk);
  assert.deepEqual([...storage.files.keys()], [apk, feed]);
  assert.deepEqual(JSON.parse(storage.files.get(feed)), release);
  const corrupt = bucket();
  corrupt.publicHash = () => "unexpected";
  await assert.rejects(publish(release, data, corrupt), /Public APK/);
  assert.equal(corrupt.files.has(feed), false);
});

test("same or lower code, certificate changes and bucket errors cannot replace a release", async () => {
  for (const previous of [release, { ...release, versionCode: 6 }, { ...release, versionCode: 4, certificate: "other" }]) {
    const storage = bucket(previous);
    await assert.rejects(publish(release, data, storage));
    assert.equal(storage.files.size, 0);
  }
  const failed = bucket();
  failed.readPointer = () => { throw Error("Unauthorized"); };
  await assert.rejects(publish(release, data, failed));
  assert.equal(failed.files.size, 0);
});
