import type {Transfer} from "../services/workspace";
import {backupKey,backupVersion,type GalleryFile} from "./backupPlan";
import type {Entry} from "./model";

export function backupReview(media: GalleryFile[], jobs: Transfer[], cloud: Entry[]) {
  const owned = new Map(cloud.filter(f=>!f.trashed && !f.deletionPending).map(f=>[f.id,f]));
  const receipts = new Map<string,Transfer>();
  const priority = { Complete:4, Running:3, Paused:3, Cancelling:3, Failed:2, Cancelled:1 };
  const downloads = new Set<string>();
  for (const j of jobs) {
    const f=j.file;
    if (j.direction==="Download") {
      if (["Running","Paused","Cancelling"].includes(j.status)) downloads.add(f.id);
      continue;
    }
    if (!f.uri || !f.backupVersion || (j.status==="Complete" && owned.get(f.id)?.size!==f.size)) continue;
    const k=backupKey(f.uri,f.backupVersion);
    if (priority[j.status] > (priority[receipts.get(k)?.status ?? "Cancelled"] || 0) || !receipts.has(k)) receipts.set(k,j);
  }
  const local = new Set<string>(), present = new Set<string>();
  const missing: GalleryFile[] = [], covered: Transfer[] = [];
  let failed=0, skipped=0, pending=0, cancelled=0;
  for (const item of new Map(media.map(f=>[f.uri,f])).values()) {
    local.add(JSON.stringify([item.name,item.size]));
    const job=receipts.get(backupKey(item.uri,backupVersion(item)));
    if (!job) missing.push(item);
    else if (job.status==="Complete") {
      covered.push(job);
      present.add(job.file.id);
      if(job.alreadyBackedUp) skipped++;
    } else if (job.status==="Failed") failed++;
    else if (job.status==="Cancelled") cancelled++;
    else pending++;
  }
  // A matching name and size only prevents an unnecessary download. It never authorizes cleanup.
  const restore=[...owned.values()].filter(f=>!downloads.has(f.id) && !present.has(f.id) && !local.has(JSON.stringify([f.name,f.size])));
  return {covered, uploaded:covered.length-skipped, skipped, pending, failed, cancelled, missing, restore};
}
