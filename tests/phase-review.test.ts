import test from "node:test";
import assert from "node:assert/strict";
import {stem, numbered, monthRange, extensionQuery} from "../src/library/organizationRules";

test("rename keeps final extension and respects dotfiles and folders", () => {
  assert.equal(stem(".config"), ".config");
  assert.equal(numbered(" Trip ", "img.JPG", 0, false), "Trip 001.JPG");
  assert.equal(numbered("Set", "a.b", 11, true), "Set 012");
  assert.equal(stem("a.tar.gz"), "a.tar");
});

test("month filter uses local calendar boundaries", () => {
  assert.equal(monthRange("2025-13"), undefined);
  assert.equal(monthRange("2024-02")?.to, new Date(2024, 1, 29).getTime());
});

test("extension mode only applies to standalone suffix queries", () => {
  assert.equal(extensionQuery(" .PDF "), ".pdf");
  assert.equal(extensionQuery("notes.pdf"), "");
});
