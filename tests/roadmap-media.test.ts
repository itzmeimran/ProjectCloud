import test from "node:test";
import assert from "node:assert/strict";
import { captionAt, parseCaptions } from "../src/media/cues";
test("captions switch at cue boundaries and survive reverse seeks", () => {
  const list = parseCaptions(
    "WEBVTT\n\n00:02.000 --> 00:03.000\nTwo\n\n1\n00:00:01,000 --> 00:00:02,000\n<i>One</i>",
  );
  assert.deepEqual(
    [0, 1, 2, 3, 1.2].map((t) => captionAt(list, t)),
    ["", "One", "Two", "", "One"],
  );
  assert.throws(() => parseCaptions("invalid"));
});
