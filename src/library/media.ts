import type { Entry } from "./model";
export const sky = require("../assets/sky.jpg");
const alpine = require("../assets/alpine.png"),
  dunes = require("../assets/dunes.png");
const samples: Record<string, number> = {
  coast: require("../assets/coast.png"),
  alpine,
  panorama: alpine,
  dunes,
  square: dunes,
  sky,
};
export function picture(f: Entry) {
  return f.uri ? { uri: f.uri } : (samples[f.sourceId ?? ""] ?? sky);
}
export function playback(f: Entry) {
  return f.uri
    ? { uri: f.uri }
    : f.kind === "audio"
      ? require("../assets/studio-tone.mp3")
      : require("../assets/motion-study.mp4");
}

const ratios: Record<string, number> = {
  coast: 1,
  sky: 3 / 4,
  square: 1.5,
  panorama: 1.5,
};
export function imageAspect(f: Entry) {
  return f.aspectRatio ?? ratios[f.sourceId ?? ""] ?? 1.5;
}
