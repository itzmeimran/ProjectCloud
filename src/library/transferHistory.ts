import type { Transfer } from "../services/workspace";

export type QueueRow =
  | { key: string; day: string; count: number }
  | { key: string; media: Transfer[] }
  | { key: string; job: Transfer }
  | { key: string; id: string; rows: Transfer[] };

export function transferTime(job: Transfer) {
  const sent = job.direction === "Upload" && (job.status === "Complete" || job.verifying);
  const time = sent ? job.uploadedAt ?? job.finishedAt : job.finishedAt;
  return time && Number.isFinite(time) && time > 0 && time <= 8.64e15 ? time : 0;
}

export function transferRows(visible: Transfer[], expanded: string[], history: boolean, columns: number) {
  const data: QueueRow[] = [];
  function append(jobs: Transfer[], prefix: string) {
    const groups = new Map<string, Transfer[]>();
    const loose: Transfer[] = [];
    for (const job of jobs) {
      if (!job.group) {
        loose.push(job);
        continue;
      }
      const id = prefix + job.group.id;
      const group = groups.get(id);
      if (group) group.push(job);
      else groups.set(id, [job]);
    }
    function files(rows: Transfer[]) {
      const media: Transfer[] = [];
      for (const job of rows) {
        if (history && (job.file.kind === "image" || job.file.kind === "video")) media.push(job);
        else data.push({ key: job.id, job });
      }
      for (let i = 0; i < media.length; i += columns) {
        data.push({ key: "media:" + media[i].id, media: media.slice(i, i + columns) });
      }
    }
    for (const [id, rows] of groups) {
      data.push({ key: "group:" + id, id, rows });
      if (expanded.includes(id)) files(rows.filter(job => job.file.kind !== "folder"));
    }
    files(loose);
  }

  if (!history) {
    append(visible, "");
    return data;
  }
  const date = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const days = new Map<string, Transfer[]>();
  for (const job of [...visible].sort((a, b) => transferTime(b) - transferTime(a))) {
    const time = transferTime(job);
    const day = time ? date.format(time) : "Date unavailable";
    const rows = days.get(day);
    if (rows) rows.push(job);
    else days.set(day, [job]);
  }
  for (const [day, rows] of days) {
    const count = rows.filter(job => job.file.kind !== "folder").length;
    data.push({ key: "day:" + day, day, count });
    append(rows, day + ":");
  }
  return data;
}

export function latestSummary(jobs:Transfer[]){
 let last:Transfer|undefined;
 for(const job of jobs)if(job.status==="Complete" && job.queuedAt && !job.alreadyBackedUp && (!last||transferTime(job)>transferTime(last)) && transferTime(job)>job.queuedAt)last=job;
 if(!last?.queuedAt)return;
 const seconds=Math.ceil((transferTime(last)-last.queuedAt)/1000);
 return {size:last.file.size,seconds,speed:Math.round(last.file.size/seconds)};
}
export function historyTotals(jobs:Transfer[],now=new Date()){
 const today=new Date(now);today.setHours(0,0,0,0);
 const week=new Date(today);week.setDate(week.getDate()-6);
 const month=new Date(today);month.setDate(month.getDate()-29);
 const day={count:0,bytes:0},seven={count:0,bytes:0},thirty={count:0,bytes:0};
 for(const j of jobs){
   const time=transferTime(j);
   if(j.status!=="Complete"||j.alreadyBackedUp||j.file.kind==="folder"||time>now.getTime())continue;
   if(time>=month.getTime()){thirty.count++;thirty.bytes+=j.file.size}
   if(time>=week.getTime()){seven.count++;seven.bytes+=j.file.size}
   if(time>=today.getTime()){day.count++;day.bytes+=j.file.size}
 }
 return {day,seven,thirty};
}
