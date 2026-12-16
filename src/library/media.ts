import type { Entry } from "./model";
export const sky = require("../assets/sky.jpg");
const study = require("../assets/color-study.jpg");
export function localUri(uri?: string) {
  return uri && /^(file|content|blob):/i.test(uri) ? uri : undefined;
}
export function picture(f: Entry) {
  const uri = localUri(f.uri);
  if (uri) return { uri };
  if (f.uri || !f.sourceId) return undefined;
  if (["dunes", "square"].includes(f.sourceId)) return study as number;
  if (["sky", "coast", "alpine", "panorama"].includes(f.sourceId))
    return sky as number;
  return undefined;
}
export function playback(f: Entry) {
  const uri = localUri(f.uri);
  if (uri) return { uri };
  if (f.uri) return null;
  if (f.sourceId === "voice")
    return require("../assets/studio-tone.mp3") as number;
  if (f.sourceId === "motion")
    return require("../assets/motion-study.mp4") as number;
  return null;
}
