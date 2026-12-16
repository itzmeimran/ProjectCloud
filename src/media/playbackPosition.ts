// The local demo has one workspace. Keep position in memory and discard on logout.
const positions = new Map<string, number>();
export function playbackPosition(key: string) {
  return positions.get(key) ?? 0;
}
export function rememberPosition(key: string, seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return;
  positions.delete(key);
  if (seconds > 0) positions.set(key, seconds);
  if (positions.size > 128) positions.delete(positions.keys().next().value!);
}
export function clearPositions() {
  positions.clear();
}
