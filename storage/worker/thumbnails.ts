import { encode, generate, layout, open, seal } from "../../supabase/functions/cloud-storage/format.mjs";

type Input = {
  item:string; owner:string; source:string; previous:string|null; version:string; kind:string;
  total:number; part:number; segment:number; key:string; wrapped:string; url:string; receipt:string; digest:string;
};
type Call = (op:string, body?:Record<string,unknown>)=>Promise<any>;

function start(script:string) {
  const child = new Deno.Command("java", {args:["-Xmx192m","-XX:+UseSerialGC","-cp",
    Deno.env.get("CLOUD_VERIFIER_CLASSPATH")!, "app.cloudspace.storage.CompactMedia",script],
    stdin:"piped",stdout:"piped",stderr:"inherit"}).spawn();
  const output = child.stdout.pipeThrough(new TextDecoderStream()).getReader();
  const input = child.stdin.getWriter();
  async function frame(fields:(string|number)[]) {
    if (fields.some(s=>/\s/.test(String(s)))) throw Error("Invalid frame");
    await input.write(new TextEncoder().encode(fields.join(" ")+"\n"));
    let line="";
    while (!line.endsWith("\n")) {
      const {value,done} = await output.read();
      if (done || line.length>45000) throw Error("Reader stopped");
      line+=value;
    }
    const [width,height,bytes,data] = line.trim().split(" ");
    if (!data || data.length>43768) throw Error("Invalid result");
    return {width:Number(width),height:Number(height),bytes:Number(bytes),data};
  }
  return {
    async run(fields:(string|number)[]) {
      const timeout=setTimeout(()=>{try{child.kill()}catch{/* exited */}},120000);
      try {return await frame(fields)} finally {clearTimeout(timeout)}
    },
    async close() {
      await input.close().catch(()=>{});
      await child.status;
    },
  };
}

export async function backfill(request:Call, roots:Record<string,string>, active:string, args:string[]) {
  // Each retry gets a fresh signed nonce. The same derivative ID and pinned
  // source make publication safe if the previous response was lost.
  const call:Call=async (op,body)=>{
    for (let attempt=0;;attempt++) {
      try { return await request(op,body) }
      catch (error) {
        if (attempt>=2) throw error;
        await new Promise(resolve=>setTimeout(resolve,3000*(attempt+1)));
      }
    }
  };
  const limit=Number(args[1]), lanes=Number(args[2]), script=args[4];
  if (!Number.isInteger(lanes) || lanes<1 || lanes>4 || !script) throw Error("Invalid options");
  const check=await call("check");
  if (!check.ready || check.active!==active || check.thumbnailBudget!==104857600) throw Error("Unexpected budget");
  const stats={published:0,skipped:0,failed:0,read:0,stored:0};
  let free = check.thumbnailBudget-check.thumbnailBytes;
  const workers:Array<ReturnType<typeof start>|undefined> = Array(lanes);
  async function render(row:Input, lane:number) {
    const url=new URL(row.url);
    if (url.origin!=="https://s3.eu-central-003.backblazeb2.com" ||
      url.searchParams.get("versionId")!==row.receipt || row.version!==(row.previous||row.item))
      throw Error("Unbound source");
    const source=layout(row.owner,row.version,row.total,row.part,row.segment);
    const key=await open(roots[row.key],row.key,source,row.wrapped);
    const id=crypto.randomUUID(), next=await generate();
    const raw=new Uint8Array(await crypto.subtle.exportKey("raw",key));
    const target=new Uint8Array(await crypto.subtle.exportKey("raw",next));
    const laneWorker=workers[lane]??=start(script);
    let rendered;
    try {
      rendered=await laneWorker.run([row.owner,row.version,id,row.total,row.part,row.segment,row.url,
        encode(raw),encode(target),row.previous?"png":row.kind==="video"?"video":row.digest]);
    } finally {raw.fill(0);target.fill(0)}
    const {data,width,height,bytes}=rendered;
    stats.read+=bytes;
    const stored=atob(data).length;
    const wrapped=await seal(roots[active],active,layout(row.owner,id,stored-56,5242880,65536),next);
    const fields={owner:row.owner,item:row.item,source:row.source,previous:row.previous,id,wrapped,width,height,data};
    return {fields,stored};
  }
  async function publish({fields,stored}:Awaited<ReturnType<typeof render>>) {
    for (let pause=0; ;pause++) {
      const result=await call("thumbnailPublish",fields);
      if (result.ready) { stats.published++;stats.stored+=stored;free-=stored;return }
      if (result.skip) { stats.skipped++;return }
      if (!result.full || pause>=60) throw Error("Budget unavailable");
      if (!pause) console.log("Waiting for provider cleanup");
      await new Promise(resolve=>setTimeout(resolve,15000));
    }
  }
  try {
    for (const mode of args[3]==="all"?["png","missing"]:[args[3]]) {
      let cursor=args[5] || "";
      while (!limit || stats.published<limit) {
        // Avoid holding signed source URLs through the cleanup grace period.
        for (let wait=0; free<32824; wait++) {
          if (wait>=60) throw Error("Budget unavailable");
          if (wait) await new Promise(resolve=>setTimeout(resolve,15000));
          free=check.thumbnailBudget-(await call("check")).thumbnailBytes;
          if (!wait && free<32824) console.log("Waiting for provider cleanup");
        }
        const batch=await call("thumbnailBatch",{cursor,mode});
        const rows:Input[]=batch.rows.slice(0, Math.min(Math.floor(free/32824),limit ? limit-stats.published : 16));
        if (!rows.length) break;
        cursor=rows[rows.length-1].item;
        const before=stats.failed;
        function failed(e:unknown) {
          stats.failed++;
          console.error("Thumbnail failed",mode,e instanceof Error && /^(Storage service status|Reader stopped|Budget unavailable)/.test(e.message)?e.message:"processing");
        }
        await Promise.all(Array.from({length:lanes},async (_,lane)=>{
          // Overlap the verified upload of one small tile with the next
          // source download. Keep at most one pending publication per lane.
          let pending=Promise.resolve();
          for (let row; (row=rows.shift());) {
            try {
              let output;
              try {
                output=await render(row,lane);
              } catch {
                await workers[lane]?.close();
                workers[lane]=undefined;
                await new Promise(resolve=>setTimeout(resolve,2000));
                output=await render(row,lane);
              }
              await pending;
              pending=publish(output).catch(failed);
            } catch (e) {
              failed(e);
              await workers[lane]?.close();
              workers[lane]=undefined;
            }
            if (stats.failed-before>=3) break;
          }
          await pending;
        }));
        console.log(mode, JSON.stringify(stats));
        if (stats.failed-before>=3) throw Error("Repeated worker failures");
      }
    }
  } finally { await Promise.all(workers.map(w=>w?.close())) }
  if (stats.failed) Deno.exitCode=1;
}
