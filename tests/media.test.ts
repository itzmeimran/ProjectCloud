import test from "node:test";
import assert from "node:assert/strict";
import { generateThumbnail, ThumbnailQueue } from "../src/media/derivatives";
const source = { owner: "one", file: "f", version: "v1" };
const image = {
  uri: "private",
  width: 128,
  height: 80,
  bytes: 30,
  mime: "image/png",
};
test("failed encrypted commit abandons its reservation and releases private output", async () => {
  const events: string[] = [];
  await assert.rejects(
    generateThumbnail(
      source,
      128,
      {
        render: async () => image,
        release: async () => {
          events.push("release");
        },
      },
      {
        reserve: async () => ({ ticket: "reservation" }),
        encryptAndCommit: async () => {
          throw Error("transfer failed");
        },
        abandon: async () => {
          events.push("abandon");
        },
      },
      new AbortController().signal,
    ),
  );
  assert.deepEqual(events, ["abandon", "release"]);
});
test("already published variant skips decode", async () => {
  await generateThumbnail(
    source,
    128,
    { render: async () => assert.fail(), release: async () => assert.fail() },
    {
      reserve: async () => null,
      encryptAndCommit: async () => assert.fail(),
      abandon: async () => assert.fail(),
    },
    new AbortController().signal,
  );
});
test("requests coalesce only for the same account and file version, obey limit, and can retry", async () => {
  const queue = new ThumbnailQueue(1);
  let active = 0,
    runs = 0;
  const job = async () => {
    runs++;
    assert.equal(++active, 1);
    await new Promise((r) => setTimeout(r, 1));
    active--;
  };
  const first = queue.schedule(source, 256, job);
  assert.equal(first, queue.schedule(source, 256, job));
  await Promise.all([
    first,
    queue.schedule({ ...source, owner: "two" }, 256, job),
    queue.schedule({ ...source, version: "v2" }, 256, job),
  ]);
  assert.equal(runs, 3);
  await assert.rejects(
    queue.schedule(source, 256, async () => {
      throw Error("invalid image");
    }),
  );
  await queue.schedule(source, 256, job);
  assert.equal(runs, 4);
});
