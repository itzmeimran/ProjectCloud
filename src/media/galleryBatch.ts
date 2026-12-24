type Preview = { uri: string; bytes: number };
type Load = (owner:string, items:string[], wifi:boolean, edge:number) => Promise<Record<string,Preview>>;

// Only combine requests pending in the same render burst. No grant or
// decrypted file is retained here after delivery to the thumbnail pool.
export function galleryBatches(load:Load) {
  type Item = { id:string; resolve:(p:Preview)=>void; reject:(reason:unknown)=>void };
  const waiting = new Map<string, Item[]>();
  return (owner:string,id:string,wifi:boolean,edge:number) => new Promise<Preview>((resolve,reject)=>{
    const key=JSON.stringify([owner,wifi,edge]);
    const group: Item[]=waiting.get(key) ?? [];
    group.push({id,resolve,reject});
    if (group.length===8) waiting.delete(key);
    else waiting.set(key,group);
    if (group.length!==1) return;
    setTimeout(async ()=>{
      if (waiting.get(key)===group) waiting.delete(key);
      try {
        const results=await load(owner,group.map(item=>item.id),wifi,edge);
        for(const item of group) {
          const result=results[item.id];
          if(result?.uri) item.resolve(result);
          else item.reject(new Error("Preview unavailable"));
        }
      } catch(error) {
        for(const item of group) item.reject(error);
      }
    },16);
  });
}
