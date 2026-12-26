import assert from "node:assert/strict";
import { test } from "node:test";
import { AndroidUpdates, updateController } from "../src/updates/controller";

function device() {
  const release = { code: 6, version: "1.3.1", bytes: 1000, notes: "", compatible: true, dismissed: false, ready: false };
  const calls: string[] = [];
  let allowed = false;
  const native: AndroidUpdates = {
    version: "1.3.0",
    check: async () => release,
    seen: code => calls.push("seen " + code),
    dismiss: () => { release.dismissed = true; },
    addListener: () => ({ remove: () => {} }),
    cancel: () => calls.push("cancel"),
    download: async () => { calls.push("download"); },
    canInstall: () => allowed,
    openSettings: async () => { calls.push("settings"); },
    install: async () => { calls.push("install"); },
  };
  const client = updateController(native, async () => "signed-link");
  return { native, release, client, calls, allow: () => { allowed = true; }, phase: () => client.state.getState().phase };
}

test("automatic checks respect version dismissal, manual checks can reopen it", async () => {
  const { native, release, client, phase, calls } = device();
  await client.check();
  assert.equal(phase(), "available");
  client.close();
  assert.equal(release.dismissed, true);
  const relaunched = updateController(native, async () => "signed-link");
  await relaunched.check();
  assert.equal(relaunched.state.getState().phase, "hidden");
  await relaunched.check(true);
  assert.equal(relaunched.state.getState().phase, "available");
  assert.deepEqual(calls, ["seen 6"]);
});

test("download and return from Android permission settings both wait for user confirmation", async () => {
  const { client, phase, allow, calls } = device();
  await client.check();
  await client.download();
  assert.equal(phase(), "permission");
  await client.install();
  allow();
  client.resume();
  assert.equal(phase(), "ready");
  assert.deepEqual(calls, ["seen 6", "download", "settings"]);
  await client.install();
  assert.equal(phase(), "ready");
  assert.equal(calls.at(-1), "install");
});

test("cancel ignores late completion and never opens installer", async () => {
  const { client, phase, calls } = device();
  await client.check();
  const pending = client.download();
  await Promise.resolve();
  client.close();
  await pending;
  assert.equal(phase(), "hidden");
  assert.deepEqual(calls, ["seen 6", "download", "cancel"]);
});

test("failed verification prevents installation and retries with a fresh check", async () => {
  const { native, client, phase, calls } = device();
  native.download = async () => { throw Error("digest mismatch"); };
  await client.check();
  await client.download();
  await client.install();
  assert.equal(phase(), "retry");
  assert.deepEqual(calls, ["seen 6"]);
  native.check = async () => null;
  client.retry();
  await Promise.resolve();
  assert.equal(phase(), "current");
});

test("network failures and incompatible releases are silent unless requested", async () => {
  const { native, client, release, phase } = device();
  native.check = async () => { throw Error("offline"); };
  await client.check();
  assert.equal(phase(), "hidden");
  await client.check(true);
  assert.equal(phase(), "failed");
  client.close();
  native.check = async () => ({ ...release, compatible: false });
  await client.check();
  assert.equal(phase(), "hidden");
  await client.check(true);
  assert.equal(phase(), "incompatible");
});

test("reminding skips automatic prompts but allows a manual check", async () => {
  const {native,client,release,phase}=device();
  native.remind=code=>{assert.equal(code,6);release.dismissed=true};
  await client.check();
  client.later();
  assert.equal(phase(),"hidden");
  assert.equal(release.dismissed,true);
  await client.check(true);
  assert.equal(phase(),"available");
});

test("background transfer finishes without opening installer or cancelling", async () => {
  const {client,native,calls,phase}=device();
  let finish!:()=>void;
  native.download=()=>new Promise<void>(resolve=>{finish=resolve});
  await client.check();
  const transfer=client.download();
  await Promise.resolve();
  client.minimize();
  assert.equal(phase(),"downloading");
  finish();
  await transfer;
  assert.equal(phase(),"permission");
  assert.deepEqual(calls,["seen 6"]);
});

test("only installed native update triggers the one-time notes",async()=>{
  const {native,client,phase}=device();
  native.installedUpdate=()=>"New previews";
  await client.check();
  assert.equal(phase(),"updated");
  client.close();
  await client.check();
  assert.equal(phase(),"available");
});

test("a realtime hint bypasses throttling but only an eligible feed result alerts Android", async () => {
  const {native,client,release,calls,phase} = device();
  native.alert = code => calls.push("alert " + code);
  native.check = async () => null;
  await client.check();
  native.check = async () => ({...release,dismissed:true});
  client.releaseChanged();
  await Promise.resolve();
  assert.equal(phase(),"hidden");
  native.check = async () => release;
  client.releaseChanged();
  await Promise.resolve();
  assert.equal(phase(),"available");
  assert.deepEqual(calls,["alert 6"]);
  await client.download();
  assert.deepEqual(calls,["alert 6","seen 6","download"]);
});

test("a racing publication rechecks the feed and ignores the stale result", async () => {
  const {native,client,release,calls} = device();
  native.alert = code => calls.push("alert " + code);
  const first = client.check();
  native.check = async () => ({...release,code:7});
  client.releaseChanged();
  await first;
  await Promise.resolve();
  assert.deepEqual(calls,["alert 7"]);
});
