import type { Entry } from "../library/model";

const day = 86_400_000;

export function trashRetention(item: Pick<Entry, "trashedAt" | "deletionPending">, now: number) {
  if (item.deletionPending) return { label: "Deletion queued", urgent: true };
  const start = item.trashedAt;
  if (start === undefined || !Number.isFinite(start)) {
    return { label: "Date unavailable", urgent: false };
  }
  const deadline = start + 30 * day;
  const remaining = deadline - now;
  const days = Math.min(30, Math.ceil(remaining / day));
  const label = remaining <= 0 ? "Deletion due"
    : remaining < day ? "Less than a day"
    : days === 1 ? "1 day left" : days + " days left";
  return { label, urgent: days <= 3, deadline };
}
