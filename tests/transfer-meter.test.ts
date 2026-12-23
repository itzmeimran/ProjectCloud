import assert from "node:assert/strict";
import test from "node:test";
import { makeEntry } from "../src/library/model";
import { aggregate, sent, TransferMeter } from "../src/library/transferMeter";
import type { Transfer } from "../src/services/workspace";

const MB = 1_000_000;
function upload(id: string, size: number, done = 0): Transfer {
  return {
    id, direction: "Upload", status: "Running", file: makeEntry(id, "image", null, size * MB),
    generation: 1, progress: Math.floor(100 * done / size), transferredBytes: done * MB,
  };
}

function sample(id: string, size: number, done: number) {
  return { id, account: "test", generation: 1, total: size * MB, done: done * MB, speed: 50 * MB };
}

test("an expired sample, older poll or replay cannot rewind 800 MB to 798 MB", () => {
  const meter = new TransferMeter("test");
  const uploads = [upload("a", 798, 798), upload("b", 242)];
  meter.sync(uploads);
  meter.read(0, true);
  meter.sample(sample("b", 242, 2));
  const total = (time: number) => meter.read(time, true)!.jobs.reduce((n, j) => n + sent(j), 0);
  assert.equal(total(200), 800 * MB);
  meter.sync(uploads);
  assert.equal(total(4200), 800 * MB);
  meter.sample(sample("b", 242, 0));
  meter.sample(sample("b", 242, 2));
  assert.equal(total(4400), 800 * MB);
  assert.equal(uploads[1].transferredBytes, 0);
  meter.sample(sample("b", 242, 4));
  const fresh = meter.read(10000, true)!;
  assert.equal(fresh.speed, 0.4 * MB);
  assert.equal(sent(fresh.jobs[1]), 4 * MB);
});

test("20 parallel streams share one clock and repeated polls do not add speed", () => {
  const meter = new TransferMeter("test");
  const jobs = Array.from({ length: 20 }, (_, i) => upload(String(i), 100));
  meter.sync(jobs);
  meter.read(0, true);
  for (let second = 1; second <= 14; second++) {
    for (const j of jobs) meter.sample(sample(j.id, 100, second / 5));
    if (second % 3 === 0) meter.sync(jobs);
    const result = meter.read(second * 1000, true)!;
    assert.equal(result.measuring, second < 3);
    assert.equal(result.speed, second < 3 ? 0 : 4 * MB);
  }
  for (let second = 15; second < 24; second++) meter.read(second * 1000, true);
  assert.equal(meter.read(24000, true)!.speed, 0);
});

test("new jobs, stale events, completion and a fresh retry have independent baselines", () => {
  const meter = new TransferMeter("test");
  const original = upload("a", 10, 6);
  meter.sync([original]);
  meter.read(0, true);
  meter.sample({ ...sample("a", 10, 10), account: "other" });
  meter.sample({ ...sample("a", 10, 10), generation: 2 });
  assert.equal(meter.read(3000, true)!.speed, 0);
  meter.sync([{ ...original, status: "Complete" }, upload("b", 1000, 900)]);
  assert.equal(meter.read(4000, true)!.speed, 0);
  meter.sync([{ ...upload("b", 1000), generation: 2 }]);
  meter.sample(sample("b", 1000, 950));
  const retry = meter.read(5000, true)!;
  assert.equal(sent(retry.jobs[0]), 0);
  assert.equal(retry.speed, 0);
  meter.sample({ ...sample("b", 1000, 20), generation: 2 });
  assert.equal(meter.read(25000, true)!.speed, 0);
  assert.equal(meter.read(26000, false)!.measuring, false);
});

test("batch percent weights bytes and reserves completion for verification", () => {
  const photos = Array.from({length: 20}, (_, i) => ({...upload(String(i), 5), status: "Complete" as const}));
  assert.equal(aggregate([...photos, upload("a", 450), upload("b", 450)]).percent, 10);
  assert.equal(aggregate([...photos, upload("a", 0)]).calculating, true);
  assert.equal(aggregate([upload("a", 5, 5)]).percent, 99);
  assert.equal(aggregate([...photos, {...upload("a", 5), verifying:true}]).percent, 99);
  assert.equal(aggregate(photos).percent, 100);
  assert.equal(aggregate([upload("a", 10, 5), {...upload("b", 30), status:"Cancelled"}]).percent, 50);
});

test("an isolated buffer flush is smoothed but sustained faster uploads register", () => {
  const meter = new TransferMeter("test");
  meter.sync([upload("video", 1000)]);
  meter.read(0, true);
  let sentMB = 0;
  for (let i = 1; i <= 20; i++) {
    sentMB += i === 6 || i > 10 ? 30 : 3;
    meter.sample(sample("video", 1000, sentMB));
    const result = meter.read(i * 1000, true)!;
    if (i >= 3 && i <= 10) assert.equal(result.speed, 3 * MB);
    if (i === 20) assert.equal(result.speed, 30 * MB);
  }
});
