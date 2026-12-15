import test from "node:test";
import assert from "node:assert/strict";
import { activeFiles, applyChange, makeEntry } from "../src/library/model";
const folder = makeEntry("Studio", "folder", null),
  child = makeEntry("Notes", "document", folder.id);
test("trash hides a whole folder; restore and purge preserve tree integrity", () => {
  const trash = applyChange([folder, child], {
    type: "trash",
    ids: [folder.id],
  });
  assert.equal(activeFiles(trash).length, 0);
  assert.equal(
    activeFiles(applyChange(trash, { type: "restore", ids: [folder.id] }))
      .length,
    2,
  );
  assert.equal(
    applyChange(trash, { type: "purge", ids: [folder.id] }).length,
    0,
  );
});
test("copy remaps nested parents and rejects cyclic destinations", () => {
  const files = [folder, child];
  assert.throws(() =>
    applyChange(files, { type: "move", ids: [folder.id], parent: folder.id }),
  );
  const copies = applyChange(files, {
    type: "copy",
    ids: [folder.id, child.id],
    parent: null,
  });
  assert.equal(copies.length, 4);
  assert.equal(copies[3].parent, copies[2].id);
  assert.notEqual(copies[3].id, child.id);
});
test("case insensitive duplicate names are rejected", () => {
  assert.throws(() =>
    applyChange([folder], {
      type: "create",
      entry: makeEntry("studio", "folder", null),
    }),
  );
});
