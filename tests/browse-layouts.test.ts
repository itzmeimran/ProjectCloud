import test from "node:test";
import assert from "node:assert/strict";
import { browseRows, datedFolderRows, folderRows, folderSummary, mediaColumns, fileLayouts, mediaLayouts, selectedLayout, storedMode, waterfall } from "../src/library/browseLayouts";
import { makeEntry } from "../src/library/model";

test("file and media layouts round-trip saved preferences", () => {
  assert.deepEqual(fileLayouts, ["Basic grid", "Waterfall", "List"]);
  assert.deepEqual(mediaLayouts, ["Compact thumbnails", "Tiles", "Waterfall"]);
  for (const layout of fileLayouts) assert.equal(selectedLayout(false, storedMode[layout]), layout);
  for (const layout of mediaLayouts) assert.equal(selectedLayout(true, storedMode[layout]), layout);
  assert.equal(selectedLayout(false, "Detailed list"), "List");
  assert.equal(selectedLayout(false, "Small grid"), "Basic grid");
  assert.equal(selectedLayout(false), "Basic grid");
  assert.equal(selectedLayout(true, "Single preview"), "Compact thumbnails");
});

test("waterfall places the next video on the shorter side and handles missing dimensions", () => {
  const media = makeEntry("fixture", "video", null);
  const tiles = waterfall([{ ...media, aspectRatio: 0.7 }, { ...media, aspectRatio: 1.6 }, media]);
  assert.deepEqual(tiles.map(tile => tile.column), [0, 1, 1]);
  assert.ok(tiles.every(tile => tile.aspect > 0));
});

test("Files uses local creation days, merges folders across pages, and separates loose files", () => {
  const folder = (name: string, day: number, hour: number) => ({
    ...makeEntry(name, "folder", null),
    created: new Date(2022, 11, day, hour).getTime(),
    modified: new Date(2026, 1, 1).getTime(),
  });
  const a = folder("Archives", 22, 23), b = folder("Photos", 21, 23), c = folder("Drafts", 22, 0);
  const pdf = makeEntry("Brand guidelines.pdf", "document", null);
  const photo = makeEntry("View.jpg", "image", null);
  for (const layout of fileLayouts) {
    const rows = datedFolderRows([a, b, c, pdf, photo], layout);
    assert.deepEqual(rows.map(r => r.label).filter(Boolean), ["22 December 2022", "21 December 2022", "Files"]);
    assert.deepEqual(rows.flatMap(r => r.items), [a, c, b, pdf, photo]);
    assert.ok(rows.every(row => !row.items.includes(b) || row.items.length === 1));
    assert.deepEqual(datedFolderRows([photo], layout), folderRows([photo], layout));
  }
  assert.equal(datedFolderRows([a, photo], "List", 3)[1].media, true);
  assert.equal(datedFolderRows([{ ...a, created: undefined }], "Basic grid")[0].label, "Date unavailable");
});

test("mixed folders keep the sorted order and tile photos and videos together", () => {
  const entries = (["folder", "folder", "image", "video", "document", "video", "audio"] as const)
    .map((kind, i) => makeEntry(String(i), kind, null));
  const rows = browseRows(entries, mediaColumns(390), 2);
  assert.deepEqual(rows.map(r => [r.media, r.items.length]), [
    [false, 2], [true, 2], [false, 1], [true, 1], [false, 1],
  ]);
  assert.deepEqual(rows.flatMap(r => r.items), entries);
  assert.equal(browseRows(entries, 3)[0].items.length, 1);
  assert.equal(mediaColumns(390), 3);
  assert.equal(mediaColumns(390, "Compact thumbnails"), 4);
  assert.equal(mediaColumns(820), 6);
});

test("page appends fill partial rows but never cross a photo date heading", () => {
  const entries = Array.from({ length: 54 }, (_, i) => makeEntry(String(i), i % 2 ? "image" : "video", "folder"));
  const label = (file: typeof entries[number]) => Number(file.name) < 52 ? "Today" : "Yesterday";
  const before = browseRows(entries.slice(0, 50), 3, 1, label);
  const after = browseRows(entries, 3, 1, label);
  assert.deepEqual(after.slice(0, 16), before.slice(0, 16));
  assert.equal(before[16].items.length, 2);
  assert.deepEqual(after.slice(16).map(row => row.items.length), [3, 1, 2]);
  assert.deepEqual(after.filter(row => row.label).map(row => row.label), ["Today", "Yesterday"]);
  assert.deepEqual(after.flatMap(row => row.items), entries);
});

test("folder layouts pack all kinds together and keep stable virtual blocks across appends", () => {
  const files = Array.from({ length: 19 }, (_, i) =>
    makeEntry(String(i), i < 2 ? "folder" : i % 3 ? "image" : "document", null));
  assert.equal(folderSummary(files.slice(0, 3), false), "2 folders · 1 file");
  assert.equal(folderSummary(files, true), "19 loaded");
  assert.deepEqual(folderRows(files.slice(1, 4), "Basic grid").map(row => row.items.length), [2, 1]);
  assert.equal(folderRows(files, "List").length, 19);
  const blocks = folderRows(files, "Waterfall");
  assert.deepEqual(blocks.map(row => row.items.length), [8, 8, 3]);
  assert.deepEqual(blocks.flatMap(row => row.items), files);
  assert.deepEqual(blocks[0], folderRows(files.slice(0, 10), "Waterfall")[0]);
  const placements = waterfall(blocks[0].items, true);
  assert.deepEqual(placements.slice(0, 3).map(tile => tile.column), [0, 1, 0]);
  assert.equal(placements[0].aspect, placements[1].aspect);
});
