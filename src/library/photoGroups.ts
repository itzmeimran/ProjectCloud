import type {Entry} from "./model";
export type Analysis={hash:string;aspect:number;sharpness:number};
export type PhotoSample=Analysis & {file:Entry};
export function similar(a:Analysis,b:Analysis){
  if(a.hash.length!==64||b.hash.length!==64||Math.abs(a.aspect/b.aspect-1)>.08)return false;
  let distance=0;
  for(let i=0;i<64;i++)if(a.hash[i]!==b.hash[i]&&++distance>6)return false;
  return true;
}
export function photoGroups(samples:PhotoSample[]){
  const groups:PhotoSample[][]=[];
  for(const item of samples){
    const group=groups.find(g=>similar(item,g[0]));
    if(group)group.push(item);else groups.push([item]);
  }
  return groups.filter(g=>g.length>1).map(g=>g.sort((a,b)=>b.sharpness-a.sharpness).map(v=>v.file));
}
export function placeKey(point:number[]){
  if(point.length!==2||!point.every(Number.isFinite)||Math.abs(point[0])>90||Math.abs(point[1])>180)return;
  return point.map(n=>n.toFixed(2)).join(", ");
}
