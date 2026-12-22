import test from "node:test";
import assert from "node:assert/strict";
import { folderPlaylist, extendPlaylist, stepPlaylist, toggleShuffle } from "../src/media/playlist";
import { makeEntry } from "../src/library/model";

const song = (name: string) => makeEntry(name + ".mp3", "audio", "music");
const a = song("A"), b = song("B"), c = song("C"), d = song("D");

test("start at the chosen song in folder order, skip other files and stop at the end", () => {
  const list = folderPlaylist(b, [a, makeEntry("Cover.jpg", "image", "music"), b, b,
    { ...song("Other"), parent: "other" }, { ...song("Gone"), trashed: true },
    { ...song("Deleted"), deletionPending: true }, { ...song("Shared"), shared: "with" }, c]);
  assert.deepEqual(list.order, [a, b, c]);
  assert.equal(list.index, 1);
  assert.equal(stepPlaylist(list, -1)?.index, 0);
  const next = stepPlaylist(list, 1)!;
  assert.equal(next.order[next.index], c);
  assert.equal(stepPlaylist(next, 1), undefined);
});

test("shuffle keeps the playing song, plays each song once and restores folder ordering", () => {
  const shuffled = toggleShuffle(folderPlaylist(b, [a, b, c, d]), () => 0);
  assert.deepEqual(shuffled.order, [b, c, d, a]);
  const next = stepPlaylist(shuffled, 1)!;
  const restored = toggleShuffle(next);
  assert.deepEqual(restored.order, [a, b, c, d]);
  assert.equal(restored.order[restored.index], c);
  assert.equal(stepPlaylist(shuffled, -1), undefined);
});

test("loading later pages preserves shuffle history and the active song", () => {
  const list = stepPlaylist(toggleShuffle(folderPlaylist(a, [a, b])), 1)!;
  const full = extendPlaylist(list, [a, b, c, d]);
  assert.deepEqual(full.order.slice(0, 2), [a, b]);
  assert.equal(full.index, 1);
  assert.equal(new Set(full.order).size, 4);
  assert.equal(full.order.length, 4);
  assert.equal(stepPlaylist(folderPlaylist(c, []), 1), undefined);
});
