import type { Transfer } from "./workspace";

export type Notice = { id: string; text: string; read: boolean; createdAt?: number };
export type Activity = Notice & { createdAt: number };

// Calendar arithmetic keeps the cutoff at local midnight across daylight-saving changes.
export function startOfWeekWindow(now: Date) {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6).getTime();
}

export function activitySections(notices: Notice[], jobs: Transfer[], now: Date, start = startOfWeekWindow(now)) {
  const times = new Map<string, number>();
  if (notices.some(n => n.createdAt === undefined)) {
    // Old notifications have no timestamp. Only use the exact transfer attempt.
    for (const job of jobs) {
      if (job.status !== "Complete" && job.status !== "Failed") continue;
      const time = job.finishedAt ?? (job.status === "Complete" ? job.uploadedAt : undefined);
      if (time) times.set(`${job.id}:${job.generation ?? 1}:${job.status.toLowerCase()}`, time);
    }
  }
  const items: Activity[] = [];
  for (const notice of notices) {
    const createdAt = notice.createdAt ?? times.get(notice.id);
    if (createdAt !== undefined && createdAt >= start && createdAt <= now.getTime()) {
      items.push({ ...notice, createdAt });
    }
  }
  items.sort((a, b) => b.createdAt - a.createdAt);
  const date = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const days = new Map<string, Activity[]>();
  for (const item of items) {
    const title = date.format(item.createdAt);
    const day = days.get(title);
    if (day) day.push(item);
    else days.set(title, [item]);
  }
  return Array.from(days, ([title, data]) => ({ title, data }));
}
