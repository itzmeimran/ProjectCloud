import { Buffer } from "node:buffer";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";
const dir = process.argv[2];
const cp = readFileSync(join(dir, "classpath.txt"), "utf8").trim();
const api = "https://eoneamhdbajbgvetxdav.supabase.co";
const apikey = readFileSync("src/services/supabase.ts", "utf8").match(
  /sb_publishable_[\w-]+/,
)[0];
const token = readFileSync(0, "utf8").trim();
const subject = JSON.parse(Buffer.from(token.split(".")[1], "base64url")).sub;
const video = "src/assets/motion-study.mp4",
  frame = join(dir, "frame.png");
const bytes = readFileSync(video),
  png = readFileSync(frame);
assert(bytes.length + png.length < 1000000);
assert(png.readUInt32BE(16) === 128 && png.readUInt32BE(20) === 72);
const version = randomUUID();
const digest = createHash("sha256").update(bytes).digest("hex");
let phase = "init",
  reserved = false,
  complete = false;
async function request(url, options = {}) {
  const r = await fetch(url, {
    ...options,
    redirect: "error",
    signal: AbortSignal.timeout(45000),
  });
  return r;
}
async function call(action, fields = {}, denied = false) {
  phase = action;
  const manage = ["trash", "purge"].includes(action);
  const r = await request(
    api +
      (manage ? "/rest/v1/rpc/cloud_manage" : "/functions/v1/cloud-storage"),
    {
      method: "POST",
      headers: {
        apikey,
        authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(
        manage
          ? { op: action, ids: [version] }
          : { action, version, ...fields },
      ),
    },
  );
  if (denied) {
    assert.equal(r.status, 409);
    return;
  }
  if (!r.ok) throw Error("HTTP " + r.status);
  return manage ? null : r.json();
}
function cipher(mode, g, path, data = Buffer.alloc(0)) {
  phase = mode;
  assert.equal(g.owner, subject);
  const key = Buffer.from(g.dek, "base64");
  assert.equal(key.length, 32);
  const input = Buffer.concat([key, data]);
  const r = spawnSync(
    "java",
    ["-Xmx64m", "-cp", cp, "MediaCipher", mode, g.owner, g.version, path],
    { input, timeout: 120000, maxBuffer: 2000000 },
  );
  key.fill(0);
  input.fill(0);
  if (r.status !== 0) throw Error("cipher failed");
  return r.stdout;
}
function validate(g, thumb = false) {
  const u = new URL(g.url);
  assert.equal(u.origin, "https://s3.eu-central-003.backblazeb2.com");
  assert(!u.username && !u.password);
  const root = "/project-cloud/" + subject + "/";
  if (thumb) {
    assert.equal(u.pathname, root + ".projectcloud/thumbnails/" + g.version + ".enc");
  } else {
    assert.equal(g.version, version);
    assert([root + ".projectcloud/uploads/" + version, root + "media-qa-" + version + ".mp4"].includes(u.pathname));
  }
}
async function put(g, path, thumb = false) {
  validate(g, thumb);
  const body = cipher("encrypt", g, path);
  phase = "PUT";
  const r = await request(g.url, { method: "PUT", body });
  assert.equal(r.status, 200);
  console.log("PASS B2 PUT", body.length, "ciphertext bytes");
}
async function playback(grant, serial) {
  assert(/^emulator-\d+$/.test(serial));
  const pkg = "app.cloudspace.playtest";
  const adb = (args, input) => {
    const r = spawnSync("adb", ["-s", serial, "shell", ...args], {
      input, encoding: "utf8", timeout: 15000,
    });
    if (r.status !== 0) throw Error("player fixture unavailable");
    return r.stdout.trim();
  };
  phase = "Android playback";
  const privateShell = (cmd, input) =>
    adb([`run-as ${pkg} sh -c '${cmd}'`], input);
  adb(["am", "force-stop", pkg]);
  try {
    privateShell("mkdir -p files && rm -f files/result && cat > files/grant",
      JSON.stringify(grant));
    adb(["am", "start", "-n", pkg + "/.Playback"]);
    for (let i = 0; i < 100; i++) {
      await delay(1000);
      const result = privateShell("if test -s files/result; then cat files/result; fi");
      if (!result) continue;
      const metrics = JSON.parse(result);
      assert.equal(metrics.status, "PASS");
      console.log("PASS Android MediaPlayer", metrics);
      return;
    }
    throw Error("player timeout");
  } finally {
    privateShell("rm -f files/grant");
  }
}
async function run() {
  console.log("Synthetic test ID", version);
  await call("reserve", {
    total: bytes.length,
    partSize: 5242880,
    segment: 65536,
    sha256: digest,
    name: "media-qa-" + version + ".mp4",
    kind: "video",
  });
  reserved = true;
  await put(await call("part", { number: 1 }), video);
  await call("stage");
  for (let i = 0; i < 36; i++) {
    const s = await call("status");
    if (s.status === "complete") {
      complete = true;
      break;
    }
    if (s.status === "failed") break;
    await delay(5000);
  }
  assert(complete);
  console.log("PASS verifier commit");
  const original = await call("read");
  validate(original);
  assert.equal(original.sha256, digest);
  cipher("seek", original, video, Buffer.from(original.url));
  console.log("PASS authenticated remote range reads");
  const t = await call("thumbnailReserve", {
    width: 128,
    height: 72,
    total: png.length,
  });
  await put(t, frame, true);
  assert((await call("thumbnailFinish", { ticket: t.version })).ready);
  const read = await call("thumbnailRead");
  validate(read, true);
  assert.equal(t.version, read.version);
  assert(read.dek !== original.dek);
  const content = await request(read.url);
  assert.equal(content.status, 200);
  cipher("verify", read, frame, Buffer.from(await content.arrayBuffer()));
  console.log("PASS encrypted thumbnail round trip");
  const unsigned = new URL(read.url);
  unsigned.search = "";
  const anon = await request(unsigned);
  assert([401, 403, 404].includes(anon.status));
  console.log("PASS unsigned read denied", anon.status);
  if (process.argv[3]) {
    const grant = await call("read");
    validate(grant);
    await playback(grant, process.argv[3]);
  }
}
try {
  await run();
} catch (e) {
  console.error(
    "FAILED",
    phase,
    e.message.startsWith("HTTP ") ? e.message : e.name,
  );
  process.exitCode = 1;
} finally {
  try {
    if (reserved && !complete)
      complete = (await call("status")).status === "complete";
    if (complete) {
      await call("trash");
      await call("read", {}, true);
      await call("thumbnailRead", {}, true);
      console.log("PASS new grants denied after trash");
      await call("purge");
      console.log("Requested purge for synthetic test ID", version);
    } else if (reserved) await call("cancel");
  } catch {
    console.error("Check cleanup for synthetic ID", version, phase);
    process.exitCode = 1;
  }
}

