import type { Transfer } from "./workspace";

export type Notice = { id: string; text: string; read: boolean; createdAt?: number };
export type Activity = Notice & { createdAt: number };

export function visibleAlerts(items: Activity[], prefs: Record<string, boolean>) {
  return items.filter(item => {
    const { kind } = activityDescription(item.text);
    if (kind === "sharing") return prefs["Sharing notifications"] !== false;
    if (kind === "storage") return prefs["Storage alerts"] !== false;
    return true;
  });
}

export function activityDay(timestamp: number, now: Date) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (timestamp >= today.getTime()) return "Today";
  today.setDate(today.getDate() - 1);
  if (timestamp >= today.getTime()) return "Yesterday";
  return new Date(timestamp).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short" });
}

export function unreadSections(sections: { title: string; data: Activity[] }[]) {
  return sections.map(({ title, data }) => ({ title, data: data.filter(n => !n.read) }))
    .filter(section => section.data.length > 0);
}

export function activityDescription(text: string) {
  const transfer = /^(Upload|Download) (complete|failed) · /.exec(text);
  if (transfer) return {
    kind: transfer[2] === "failed" ? "failure" : transfer[1] === "Upload" ? "upload" : "download",
    title: transfer[1] + " " + transfer[2],
    detail: text.slice(transfer[0].length),
  } as const;
  if (/^Storage\b/i.test(text)) return { kind: "storage", title: "Cloud storage", detail: text } as const;
  if (/\bshared\b/i.test(text)) return { kind: "sharing", title: "Sharing", detail: text } as const;
  return { kind: "notice", title: "ProjectCloud", detail: text } as const;
}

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
