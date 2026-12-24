import {mediaAccess,devicePages,folderPages,galleryStorage} from "./galleryBackup";
import {useWorkspace,workspace} from "./workspace";
import {api} from "./supabase";
import {backupReview} from "../library/backupReview";
import type {GalleryFile} from "../library/backupPlan";
import {makeEntry, type Entry} from "../library/model";

export async function reviewBackup(account:string, signal:AbortSignal) {
  const {prefs,galleryFolders}=useWorkspace.getState();
  const device=!!prefs["Device media"] || !galleryFolders.length;
  const videos=prefs["Include videos"] ?? device;
  const access=device ? await mediaAccess(videos):undefined;
  const current=()=>{
    const state=useWorkspace.getState();
    if(signal.aborted || state.mediaAccount!==account || state.locked || !state.signedIn ||
        state.prefs!==prefs || state.galleryFolders!==galleryFolders) throw Error("Backup settings changed. Scan again.");
  };
  current();
  const media:GalleryFile[]=[];
  const pages=access?devicePages(account,!!prefs["Camera only"],access):folderPages(account,galleryFolders);
  for await (const items of pages) {
    current();
    for(const f of items) if(f.size>0 && (videos || !f.mime.startsWith("video/"))) media.push(f);
  }
  const cloud:Entry[]=[];
  let cursor="";
  while(true) {
    current();
    let query=api.from("cloud_items").select("id,name,kind,size_bytes").eq("owner_id",account)
      .is("trashed_at",null).in("kind",videos?["image","video"]:["image"]).order("id").limit(1000);
    if(cursor) query=query.gt("id",cursor);
    const {data,error}=await query.abortSignal(signal);
    if(error || !data)throw Error("Could not check cloud files. Reconnect and try again.");
    if(!data.length)break;
    for(const f of data)cloud.push({...makeEntry(f.name,f.kind,null,Number(f.size_bytes)),id:f.id,owner:account});
    cursor=data[data.length-1].id;
  }
  current();
  const summary=backupReview(media,useWorkspace.getState().jobs,cloud);
  return {...summary,device,limited:access?.limited, current,
    async restoreFiles(){
      current();
      const active=new Set(useWorkspace.getState().jobs.filter(j=>j.direction==="Download" &&
        ["Running","Paused","Cancelling"].includes(j.status)).map(j=>j.file.id));
      const files=summary.restore.filter(f=>!active.has(f.id));
      if(files.length)await workspace.transfer("Download",files);
    },
    async verify(ids:string[],trash:boolean) {
      current();
      if(!galleryStorage?.reviewLocal)throw Error("Update the Android app to verify these files.");
      for(const id of ids) {
        current();
        const checked=await galleryStorage.reviewLocal(account,[id],trash);
        if(checked[0]!==id)throw Error("The backup could not be verified.");
      }
    },
  };
}
