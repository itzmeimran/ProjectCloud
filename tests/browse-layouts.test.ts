import test from "node:test";
import assert from "node:assert/strict";
import { fileLayouts, mediaLayouts, selectedLayout, storedMode, waterfall } from "../src/library/browseLayouts";
import { makeEntry } from "../src/library/model";

test("only two layouts per context with compatible saved preferences", () => {
  assert.deepEqual(fileLayouts, ["Compact list", "Folder view"]);
  assert.deepEqual(mediaLayouts, ["Compact thumbnails", "Waterfall"]);
  for (const layout of fileLayouts) assert.equal(selectedLayout(false, storedMode[layout]), layout);
  for (const layout of mediaLayouts) assert.equal(selectedLayout(true, storedMode[layout]), layout);
  assert.equal(selectedLayout(false, "Detailed list"), "Compact list");
  assert.equal(selectedLayout(false, "Small grid"), "Folder view");
  assert.equal(selectedLayout(true, "Single preview"), "Compact thumbnails");
});

test("waterfall places the next video on the shorter side and handles missing dimensions", () => {
  const media = makeEntry("fixture", "video", null);
  const tiles = waterfall([{ ...media, aspectRatio: 0.7 }, { ...media, aspectRatio: 1.6 }, media]);
  assert.deepEqual(tiles.map(tile => tile.column), [0, 1, 1]);
  assert.ok(tiles.every(tile => tile.aspect > 0));
});
