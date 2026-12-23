export const windows = [
  { name: "Any time", start: 0, end: 0 },
  { name: "22:00-06:00", start: 22, end: 6 },
  { name: "00:00-06:00", start: 0, end: 6 },
  { name: "09:00-17:00", start: 9, end: 17 },
];
export const dailyCaps=[0,250,500,1000];
export const thresholds=[0,10,20,30];
export const rates = [0, 256000, 1000000, 2000000];
export function limits(prefs: Record<string, boolean>) {
  const window = windows.find((_, i) => i > 0 && prefs["window" + i]) ?? windows[0];
  const rate = rates.find((r) => r && prefs["rate" + r]) ?? 0;
  const daily=dailyCaps.find(v=>v&&prefs["daily"+v])??0;
  const battery=thresholds.find(v=>v&&prefs["battery"+v])??0;
  return { ...window, rate,daily,battery };
}
export function outside(prefs: Record<string, boolean>, hour: number) {
  const { start, end } = limits(prefs);
  return start === end ? false : start < end ? hour < start || hour >= end : hour < start && hour >= end;
}
