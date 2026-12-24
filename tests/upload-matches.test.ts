import assert from "node:assert/strict";
import test from "node:test";
import { makeEntry } from "../src/library/model";
import { chooseMatches, planUploads, sourceGroups, type Peer } from "../src/library/uploadMatches";
import { uploadProgress } from "../src/library/uploadProgress";

function photo(name: string, uri = name, parent: string | null = null) {
  return { ...makeEntry(name, "image", parent, 1200), uri: "file:///" + uri };
}

test("a single renamed photo matches cloud content and can be skipped or kept", async () => {
  const incoming = photo("renamed.jpg");
  const fingerprints = new Map<string,string>();
  const groups = await sourceGroups([incoming], async () => "same", undefined, fingerprints);
  assert.equal(fingerprints.get(incoming.id), "same");
  const saved = new Map<string,Peer>([[incoming.id,{origin:"cloud",name:"original.jpg",photoId:"original"}]]);
  const plan = (choices = new Map()) => planUploads([incoming],null,groups,[],choices,saved);
  const [match] = plan().matches;
  assert.equal(match.reason,"identical");
  assert.equal(plan(new Map([[match.key,"skip"]])).files,0);
  assert.equal(plan(new Map([[match.key,"keep"]])).batch[0].name,"renamed.jpg");
});

test("774 selected files, skipping identical copies and keeping a different same-name photo", async () => {
  const files = Array.from({ length: 774 }, (_, i) => photo(i + ".jpg"));
  files[771] = photo("copy.jpg", "1.jpg");
  files[772] = photo("another-copy.jpg");
  files[773] = photo("2.JPG", "different-photo");
  const groups = await sourceGroups(files, async uri => uri === files[772].uri ? files[3].uri : uri);
  const initial = planUploads(files, null, groups, [], new Map());
  assert.deepEqual(initial.matches.map(m => m.reason), ["identical", "identical", "name"]);
  assert.equal(initial.matches[0].peer.file?.id, files[1].id);
  assert.equal(initial.matches[1].peer.file?.id, files[3].id);
  const skipped = chooseMatches(new Map(), initial.matches, initial.matches[0], "skip", true);
  const review = planUploads(files, null, groups, [], skipped);
  assert.equal(review.matches[2].decision, undefined);
  const choices = chooseMatches(skipped, review.matches, review.matches[2], "keep", false);
  const plan = planUploads(files, null, groups, [], choices);
  assert.equal(plan.skipped, 2);
  assert.equal(plan.files, 772);
  assert.equal(plan.batch.at(-1)?.name, "2 (2).JPG");
  const progress = uploadProgress(plan.batch.map(file => ({
    id: file.id, file, session: "batch:1", direction: "Upload", progress: 0, status: "Running",
  })));
  assert.equal(progress.total, 772);
});

test("same size, unavailable fingerprint and cloud name alone do not prove identical contents", async () => {
  const files = [photo("a.jpg"), photo("b.jpg")];
  const groups = await sourceGroups(files, async () => { throw Error("unavailable"); });
  const existing: Peer[] = [{ name: "A.jpg", origin: "cloud" }];
  const plan = planUploads(files, null, groups, existing, new Map());
  assert.equal(plan.matches.length, 1);
  assert.equal(plan.matches[0].reason, "name");
  assert.equal(plan.matches[0].peer, existing[0]);
  const skip = chooseMatches(new Map(), plan.matches, plan.matches[0], "skip", false);
  const changed = planUploads(files, null, groups, [{ ...existing[0], origin: "queue" }], skip);
  assert.equal(changed.matches[0].decision, undefined);
});

test("skipping the first name conflict preserves a later copy and reserves incoming suffixes", async () => {
  const files = [photo("a.jpg"), photo("other.jpg", "a.jpg"), photo("a (2).jpg")];
  const groups = await sourceGroups(files);
  const existing: Peer[] = [{ name: "a.jpg", origin: "cloud" }];
  const plan = planUploads(files, null, groups, existing, new Map());
  assert.equal(plan.matches[0].proposed, "a (3).jpg");
  const skip = chooseMatches(new Map(), plan.matches, plan.matches[0], "skip", false);
  const updated = planUploads(files, null, groups, existing, skip);
  assert.deepEqual(updated.batch.map(f => f.name), ["other.jpg", "a (2).jpg"]);
});

test("a skipped folder drops its children, with no bulk skipping of other folders", () => {
  const a = makeEntry("One", "folder", null);
  const b = makeEntry("Two", "folder", null);
  const files = [a, photo("a.jpg", "a", a.id), b, photo("a.jpg", "b", b.id)];
  const existing: Peer[] = [a, b].map(f => ({ origin: "cloud", name: f.name }));
  const plan = planUploads(files, null, new Map(), existing, new Map());
  const choices = chooseMatches(new Map(), plan.matches, plan.matches[0], "skip", true);
  const updated = planUploads(files, null, new Map(), existing, choices);
  assert.equal(updated.skipped, 1);
  assert.equal(updated.files, 1);
  assert.equal(updated.matches[1].decision, undefined);
  assert.equal(updated.batch[1].parent, b.id);
});

test("changing destination keeps the named folder and nested files together", () => {
  const root = makeEntry("Holiday", "folder", null);
  const nested = makeEntry("Beach", "folder", root.id);
  const entries = [root, nested, photo("a.jpg", "a", root.id), photo("b.jpg", "b", nested.id)];
  const plan = planUploads(entries, "destination", new Map(), [], new Map());
  assert.equal(plan.files, 2);
  assert.deepEqual(plan.batch.map(f => [f.name, f.parent]), [
    ["Holiday", "destination"], ["Beach", root.id], ["a.jpg", root.id], ["b.jpg", nested.id],
  ]);
});
