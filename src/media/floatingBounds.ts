export type Bounds = { left: number; top: number; right: number; bottom: number };

export function floatingBounds(width: number, height: number, top: number, left: number, right: number) {
  const w = Math.max(1, Math.min(232, width * 0.52, width - left - right - 24, (height - top - 32) * 16 / 9));
  const h = w * 9 / 16;
  const bounds = {
    left: left + 12, right: Math.max(left + 12, width - right - 12 - w),
    top: top + 12, bottom: Math.max(top + 12, height - h - 82),
  };
  return { w, h, bounds };
}

export function floatingPosition(x: number, y: number, b: Bounds, snap = false) {
  return {
    x: snap ? (x < (b.left + b.right) / 2 ? b.left : b.right) : Math.min(b.right, Math.max(b.left, x)),
    y: snap ? (y < (b.top + b.bottom) / 2 ? b.top : b.bottom) : Math.min(b.bottom, Math.max(b.top, y)),
  };
}
