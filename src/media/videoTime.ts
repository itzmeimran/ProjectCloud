export function seekTime(seconds: number, duration: number) {
  return duration > 0 && Number.isFinite(duration) && Number.isFinite(seconds)
    ? Math.max(0, Math.min(seconds, duration)) : 0;
}

export function timeAt(x: number, width: number, duration: number) {
  return width > 0 ? seekTime(x / width * duration, duration) : 0;
}

export function clock(seconds: number) {
  const value = Number.isFinite(seconds) ? Math.floor(Math.max(0, seconds)) : 0;
  const pair = (n: number) => String(n).padStart(2, "0");
  const minutes = Math.floor(value / 60);
  return (minutes >= 60 ? Math.floor(minutes / 60) + ":" + pair(minutes % 60) : minutes) + ":" + pair(value % 60);
}
