import test from "node:test";
import assert from "node:assert/strict";
import { makeEntry } from "../src/library/model";
import { possibleDuplicates, storageInsights } from "../src/library/storageInsights";

test("storage insights count nested Trash once and exclude folders and trashed copies from matches", () => {
  const folder = { ...makeEntry("Deleted", "folder", null, 900), trashed: true };
  const photo = makeEntry("beach.jpg", "image", null, 100);
  const insights = storageInsights([
    folder, photo, { ...photo, id: "copy" }, { ...photo, id: "child", parent: folder.id },
    makeEntry("book.pdf", "document", null, 600),
  ]);
  assert.equal(insights.total, 900);
  assert.deepEqual(insights.groups, [
    { type: "PDF", size: 600, count: 1 },
    { type: "Photo", size: 200, count: 2 },
    { type: "Trash", size: 100, count: 1 },
  ]);
  assert.deepEqual(insights.duplicates, { count: 1, size: 100 });
});

test("only extra files with matching names and sizes are suggested for review", () => {
  const first = makeEntry("notes.txt", "document", null, 300);
  const copy = { ...first, id: "extra", parent: "folder" };
  assert.deepEqual(possibleDuplicates([first, { ...first, size: 400 }, { ...first, name: "todo.txt" }, copy]), [copy]);
  assert.deepEqual(storageInsights([]).groups, []);
  assert.equal(storageInsights([]).total, 0);
});
