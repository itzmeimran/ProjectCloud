import { fileType } from "./fileFormat";
import { activeFiles, type Entry } from "./model";

export const typeLabels = {
  Photo: "Photos", Video: "Videos", Document: "Documents", PDF: "PDFs",
  Audio: "Audio", Archive: "Archives", Presentation: "Presentations",
  Spreadsheet: "Spreadsheets", Other: "Other files", Trash: "Trash",
};

// A matching name and size is a review hint, not proof of identical contents.
export function possibleDuplicates(live: Entry[]) {
  const seen = new Set<string>();
  return live.filter(file => {
    if (file.kind === "folder") return false;
    const key = file.name + "|" + file.size;
    if (seen.has(key)) return true;
    seen.add(key);
    return false;
  });
}

export function storageInsights(files: Entry[]) {
  const live = activeFiles(files);
  const visible = new Set(live);
  type Group = { type: keyof typeof typeLabels; size: number; count: number };
  const groups = new Map<Group["type"], Group>();
  let total = 0;
  for (const file of files) {
    if (file.kind === "folder") continue;
    const type = visible.has(file) ? fileType(file) : "Trash";
    const group = groups.get(type) ?? { type, size: 0, count: 0 };
    group.size += file.size;
    group.count++;
    groups.set(type, group);
    total += file.size;
  }
  const candidates = possibleDuplicates(live);
  return {
    total,
    groups: [...groups.values()].sort((a, b) => b.size - a.size),
    trash: groups.get("Trash"),
    duplicates: { count: candidates.length, size: candidates.reduce((sum, file) => sum + file.size, 0) },
  };
}

export function reviewPairs(files:Entry[],groups?:string[][]){
  const live=activeFiles(files).filter(f=>f.kind!=="folder");
  const index=new Map(live.map(f=>[f.id,f]));
  const copies:[Entry,Entry][]=[];
  const bursts:[Entry,Entry][]=[];
  if(groups){
    for(const group of groups){
      const matches=group.map(id=>index.get(id)).filter((f):f is Entry=>!!f);
      for(const f of matches.slice(1))copies.push([matches[0],f]);
    }
  }else{
    const first=new Map<string,Entry>();
    for(const f of live){
      const key=f.name+"|"+f.size;
      const original=first.get(key);
      if(original)copies.push([original,f]);
      else first.set(key,f);
    }
  }
  const seen=new Map<string|null,Entry>();
  for(const f of live.filter(f=>f.kind==="image" && f.capturedAt).sort((a,b)=>a.capturedAt!-b.capturedAt!)){
    const prev=seen.get(f.parent);
    if(prev && f.capturedAt!-prev.capturedAt!<=3000 && Math.min(f.size,prev.size)>=Math.max(f.size,prev.size)*0.6)
      bursts.push([prev,f]);
    seen.set(f.parent,f);
  }
  return {copies,bursts,savings:copies.reduce((sum,[,f])=>sum+f.size,0)};
}
export function recordUsage(samples:{day:string;bytes:number}[], day:string,bytes:number){
  return [...samples.filter(s=>s.day!==day),{day,bytes}].slice(-30);
}
