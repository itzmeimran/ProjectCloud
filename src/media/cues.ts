export type Cue = { start: number; end: number; text: string };
function seconds(value: string) {
  return value
    .replace(",", ".")
    .split(":")
    .reduce((n, part) => n * 60 + Number(part), 0);
}
export function parseCaptions(raw: string): Cue[] {
  if (raw.length > 1048576) throw Error("Choose a subtitle file under 1 MB.");
  const cues: Cue[] = [];
  for (const block of raw.replace(/\r/g, "").split(/\n[ \t]*\n/)) {
    const lines = block.trim().split("\n");
    const i = lines.findIndex((line) => line.includes("-->"));
    if (i < 0) continue;
    const times = lines[i].match(/^([\d:. ,]+?)\s*-->\s*([\d:.,]+)(?:\s|$)/);
    if (!times) continue;
    const start = seconds(times[1]),
      end = seconds(times[2]);
    const text = lines
      .slice(i + 1)
      .join("\n")
      .replace(/<[^>\n]*>/g, "")
      .trim()
      .slice(0, 512);
    if (Number.isFinite(end) && start >= 0 && end > start && text)
      cues.push({ start, end, text });
  }
  if (!cues.length)
    throw Error("No readable captions in this SRT or WebVTT file.");
  return cues.sort((a, b) => a.start - b.start);
}
export function captionAt(cues: Cue[], time: number) {
  let lo = 0,
    hi = cues.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (cues[mid].start <= time) lo = mid + 1;
    else hi = mid;
  }
  return lo && cues[lo - 1].end > time ? cues[lo - 1].text : "";
}
