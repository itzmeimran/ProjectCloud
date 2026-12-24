import type { Transfer } from "../services/workspace";
import { historyTotals } from "./transferHistory";
export function transferInsights(jobs: Transfer[], now = new Date()) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const month = new Date(start);
  month.setDate(start.getDate() - 29);
  const uploads = jobs.filter((j) => j.direction === "Upload");
  const { day, seven, thirty } = historyTotals(uploads, now);
  const totals = [day.bytes, seven.bytes, thirty.bytes];
  const rates: number[] = [];
  for (const j of uploads) {
    if (
      j.status !== "Complete" ||
      j.alreadyBackedUp ||
      !j.finishedAt ||
      j.finishedAt > +now ||
      j.file.size <= 0
    )
      continue;
    const elapsed = j.finishedAt - (j.queuedAt ?? j.finishedAt);
    if (elapsed >= 1000 && j.finishedAt >= +month)
      rates.push((j.file.size * 1000) / elapsed);
  }
  rates.sort((a, b) => a - b);
  return {
    totals,
    rate:
      rates.length >= 3
        ? (rates[Math.floor(rates.length / 2)] +
            rates[Math.floor((rates.length - 1) / 2)]) /
          2
        : 0,
  };
}
