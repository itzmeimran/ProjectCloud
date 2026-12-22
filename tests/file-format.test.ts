import test from "node:test";
import assert from "node:assert/strict";
import { fileType, formatBadge } from "../src/library/fileFormat";
import { kindFromName } from "../src/library/model";

test("file artwork follows the extension, including mixed case and multiple dots", () => {
  for (const [name, badge, type] of [
    ["Brand guidelines.PdF", "PDF", "PDF"],
    ["Cloud drift.mp4", "MP4", "Video"],
    ["Creative.direction.pptx", "PPTX", "Presentation"],
    ["Studio tone.wav", "WAV", "Audio"],
    ["Book.xlsx", "XLSX", "Spreadsheet"],
    ["Notes.docx", "DOCX", "Document"],
    ["backup.7z", "7Z", "Archive"],
    ["project.xyz", "XYZ", "Other"],
    [".hidden", "FILE", "Other"],
  ]) {
    const file = { name, kind: kindFromName(name) };
    assert.equal(formatBadge(file), badge);
    assert.equal(fileType(file), type);
  }
});

test("extensionless documents use their MIME type when available", () => {
  const file = { name: "Statement", kind: "document", mime: "application/pdf" } as const;
  assert.equal(formatBadge(file), "PDF");
  assert.equal(fileType(file), "PDF");
  assert.equal(formatBadge({ ...file, mime: "text/plain" }), "TXT");
});
