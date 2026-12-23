export type Point = { x: number; y: number };
export type Size = { width: number; height: number };
export const origin = { x: 0, y: 0 };
export const initialView = { scale: 1, offset: origin };
export function clampPan(offset: Point, scale: number, frame: Size, image: Size) {
  const fit = Math.min(frame.width / image.width, frame.height / image.height);
  function axis(value: number, pixels: number, viewport: number) {
    const limit = Math.max(0, (pixels * fit * scale - viewport) / 2);
    return Math.min(limit, Math.max(-limit, value));
  }
  return {
    x: axis(offset.x, image.width, frame.width),
    y: axis(offset.y, image.height, frame.height),
  };
}

export function doubleTapView(scale: number, point: Point, frame: Size, image: Size) {
  if (scale > 1) return initialView;
  const next = 2;
  return {
    scale: next,
    offset: clampPan({
      x: (frame.width / 2 - point.x) * (next - 1),
      y: (frame.height / 2 - point.y) * (next - 1),
    }, next, frame, image),
  };
}

export function nearbyTaps(first: Point, second: Point) {
  return Math.hypot(first.x - second.x, first.y - second.y) <= 36;
}
