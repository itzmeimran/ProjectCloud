import type { Entry } from "../library/model";

export function mediaWindow(list: Entry[], id: string) {
  const index = list.findIndex(item => item.id === id);
  if (index < 0) return [];
  return list.slice(Math.max(0, index - 48), index + 49).filter(item =>
    (item.kind === "image" || item.kind === "video") && !item.trashed && !item.deletionPending);
}

export function swipeStep(dx: number, velocity: number, width: number) {
  if (Math.abs(dx) < Math.min(96, width * 0.23) &&
      !(Math.abs(dx) >= 22 && Math.abs(velocity) > 0.55 && dx * velocity > 0)) return 0;
  return dx < 0 ? 1 : -1;
}

export function shouldDismiss(dy: number, velocity: number, height: number) {
  return height > 0 && (dy >= Math.min(150, height * 0.2) || (dy >= 36 && velocity > 0.65));
}

export type VideoLevel = "brightness" | "volume";

export function verticalGesture(x: number, width: number, video: boolean, dx: number, dy: number) {
  if (Math.abs(dy) <= 10 || Math.abs(dy) <= Math.abs(dx) * 1.3) return;
  if (video && x < width / 3) return "brightness";
  if (video && x > width * 2 / 3) return "volume";
  return dy > 0 ? "dismiss" : "details";
}

export function shouldShowDetails(dy: number, velocity: number, height: number) {
  return height > 0 && (-dy >= Math.min(90, height * 0.14) || (dy <= -32 && velocity < -0.6));
}

export function videoLevel(control: VideoLevel, initial: number, dy: number, height: number) {
  const min = control === "brightness" ? 0.05 : 0;
  return Math.max(min, Math.min(1, initial - dy / Math.max(1, height * 0.55)));
}

// Keep the destination in its physical slot even if navigation commits a frame later.
export function pageSlots(index: number, count: number, slot: number, jump?: number) {
  const steps = count > 1 ? [-1, 0, 1] : [0];
  return steps.map(step => ({
    slot: slot + step,
    active: step === 0,
    index: jump !== undefined && Math.sign(jump - index) === step
      ? jump : (index + step + count) % count,
  }));
}

export function nextPhoto(files: Entry[], index: number) {
  for (let distance = 1; distance < files.length; distance++) {
    const i = (index + distance) % files.length;
    if (files[i].kind === "image") return i;
  }
  return -1;
}
