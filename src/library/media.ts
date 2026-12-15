import type { Entry } from "./model";
export const sky = require("../assets/sky.jpg");
const study = require("../assets/color-study.jpg");
export function picture(f: Entry) {
  return f.uri
    ? { uri: f.uri }
    : f.sourceId === "dunes" || f.sourceId === "square"
      ? study
      : sky;
}
export function playback(f: Entry) {
  return f.uri
    ? { uri: f.uri }
    : f.kind === "audio"
      ? require("../assets/studio-tone.mp3")
      : require("../assets/motion-study.mp4");
}
