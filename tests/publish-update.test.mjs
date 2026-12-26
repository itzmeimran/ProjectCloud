import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { b2Origin, manifest, publish } from "../scripts/publish-update.mjs";

const config = { version: "1.3.0", android: { package: "app.projectcloud.mobile", versionCode: 5 } };
const badging = `package: name='app.projectcloud.mobile' versionCode='5' versionName='1.3.0'
sdkVersion:'24'
uses-permission: name='android.permission.REQUEST_INSTALL_PACKAGES'
native-code: 'arm64-v8a'`;
const cert = "Signer #1 certificate SHA-256 digest: " + "a".repeat(64);
const data = Buffer.from("APK");
const release = manifest(config, badging, cert, data, "What's new");

const origin = "https://project-cloud-apk.s3.eu-central-003.backblazeb2.com";
const apk = "project-cloud/stable/5/" + release.sha256 + "/ProjectCloud_v1.3.0.apk";

function bucket() {
  const files = new Map();
  const calls = [];
  return {
    files, calls, origin,
    registry(op) { calls.push(op); },
    put(key, value) { calls.push("put"); files.set(key, value); },
    downloadHash(key) { calls.push("verify"); return createHash("sha256").update(files.get(key)).digest("hex"); },
  };
}

test("publisher rejects wrong package, missing updater, incorrect version or debug signing", () => {
  for (const invalid of ["app.projectcloud.mobile", "REQUEST_INSTALL_PACKAGES", "1.3.0", "arm64-v8a"]) {
    assert.throws(() => manifest(config, badging.replace(invalid, "other"), cert, data, ""));
  }
  assert.throws(() => manifest(config, badging, "CN=Android Debug\n" + cert, data, ""));
});


test("local admin checks use the signed APK metadata and enforce the first updater build", () => {
  assert.equal(manifest(null, badging, cert, data, "").versionCode, 5);
  const old = badging.replace("versionCode='5'", "versionCode='4'").replace("REQUEST_INSTALL_PACKAGES", "other");
  assert.throws(() => manifest(null, old, cert, data, ""), /predates the updater/);
  assert.throws(() => manifest(null, badging, "CN=Android Debug\n" + cert, data, ""), /non-debug/);
});

test("validates the B2 origin before using credentials", () => {
  assert.equal(b2Origin("project-cloud-apk","s3.eu-central-003.backblazeb2.com").origin, origin);
  assert.throws(() => b2Origin("apk","s3.eu-central-003.backblazeb2.com"));
  assert.throws(() => b2Origin("project-cloud-apk","https://s3.eu-central-003.backblazeb2.com.example.org"));
});

test("GitHub checks, uploads and verifies before publishing. Admin staging stops before publication", async () => {
  for (const stage of [false, true]) {
    const storage = bucket();
    const result = await publish(release, data, storage, stage);
    assert.deepEqual(result, { ...release, origin });
    assert.deepEqual([...storage.files.keys()], [apk]);
    assert.deepEqual(storage.calls, ["check","put","verify",...(stage ? [] : ["publish"])]);
  }
});

test("a corrupt private download or registry error cannot publish", async () => {
  const corrupt = bucket();
  corrupt.downloadHash = () => "unexpected";
  await assert.rejects(publish(release, data, corrupt), /Stored APK/);
  assert.equal(corrupt.calls.includes("publish"), false);
  const failed = bucket();
  failed.registry = () => { throw Error("Unauthorized"); };
  await assert.rejects(publish(release, data, failed));
  assert.equal(failed.files.size, 0);
});

test("beta staging reconstructs changed bytes from a verified previous APK",async()=>{
  const base=Buffer.alloc(512*1024,21);
  const next=Buffer.from(base);
  next[15000]=50;
  const build=manifest(config,badging,cert,next,"beta");
  const storage={...bucket(),previous:async()=>({versionCode:4,data:base})};
  const staged=await publish({...build,channel:"beta"},next,storage,true);
  assert.ok(staged.delta.bytes<next.length);
  const [name,patch]=[...storage.files.entries()][0];
  assert.ok(name.startsWith("project-cloud/beta/"));
  assert.equal(patch.toString("ascii",0,4),"PCD1");
  const pieces=[];
  for(let pos=4;pos<patch.length;){
    const n=patch.readInt32BE(pos);pos+=4;
    if(n>0){const offset=patch.readInt32BE(pos);pos+=4;pieces.push(base.subarray(offset,offset+n))}
    else {pieces.push(patch.subarray(pos,pos-n));pos-=n}
  }
  assert.deepEqual(Buffer.concat(pieces),next);
  assert.ok(!storage.calls.includes("publish"));
});
