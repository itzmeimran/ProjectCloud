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
export function localUri(uri?: string) {
  return uri && /^(file|content|blob):/i.test(uri) ? uri : undefined;
}
export function picture(f: Entry) {
  const uri = localUri(f.uri);
  return uri
    ? { uri }
    : f.owner || f.uri
      ? undefined
      : samples[f.sourceId ?? ""];
}
export function playback(f: Entry) {
  const uri = localUri(f.uri);
  if (uri) return { uri };
  if (f.owner || f.uri) return null;
  if (f.sourceId === "voice")
    return require("../assets/studio-tone.mp3") as number;
  if (f.sourceId === "motion")
    return require("../assets/motion-study.mp4") as number;
  return null;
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
