// The workspace serializes these bounded checkpoints under its signed-in account.
export function withPlaybackPosition(current: Record<string, number>, key: string, seconds: number) {
  const entries = Object.entries(current).filter(([id]) => id !== key);
  if (seconds > 0) entries.push([key, seconds]);
  return Object.fromEntries(entries.slice(-128));
}
