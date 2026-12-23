import React,{useEffect,useRef,useState} from "react";
import {Platform,View} from "react-native";
import {Bell,CloudDownload,RefreshCw,ShieldCheck,Trash2} from "lucide-react-native";
import {ConfirmationSheet} from "../ConfirmationSheet";
import {galleryStorage} from "../services/galleryBackup";
import {reviewBackup} from "../services/backupReview";
import {useWorkspace,workspace} from "../services/workspace";
import {formatSize} from "../library/model";
import {Action,Label,layout,report,Sheet} from "../ui";
import {SettingsGroup, SettingsRow, SettingsToggle} from "./SettingsGroup";

type Review=Awaited<ReturnType<typeof reviewBackup>>;
type Prompt=Pick<React.ComponentProps<typeof ConfirmationSheet>,"icon"|"title"|"message"|"danger"|"confirmLabel"|"onConfirm">;
export function BackupReview(){
  const account=useWorkspace(s=>s.mediaAccount);
  const prefs=useWorkspace(s=>s.prefs);
  const [review,set]=useState<Review>();
  const [busy,wait]=useState(false);
  const [message,say]=useState("");
  const [prompt,ask]=useState<Prompt>();
  const [files,list]=useState(false);
  const [limit,show]=useState(50);
  const controller=useRef<AbortController | undefined>(undefined);
  useEffect(()=>()=>controller.current?.abort(),[]);
  if(!account || Platform.OS!=="android")return null;
  async function run(action:()=>Promise<string>){
    if(busy)return;
    wait(true); say(""); ask(undefined);
    try{say(await action())}catch{say("Check the account, connection and media access. Some files could not be checked. Scan again.")}
    finally{wait(false)}
  }
  const scan=()=>run(async()=>{
    set(undefined);
    const next=new AbortController();
    controller.current?.abort();controller.current=next;
    const result=await reviewBackup(account!,next.signal);
    set(result);
    return result.limited?"Android only allowed access to selected media.":"";
  });
  const restore=review?.restore ?? [];
  const size=restore.reduce((n,f)=>n+f.size,0);
  return <>
    <SettingsGroup title="Backup and recovery">
      {!!galleryStorage?.watchMedia && !!prefs["Automatic backup"] && !!prefs["Device media"] &&
        <SettingsToggle title="Background reminders" icon={Bell} value={!!prefs["Backup reminders"]}
          detail="Check for new media periodically. Open the app to back it up. Requires upload notifications."
          onChange={value=>workspace.preferences({prefs:{...prefs,"Backup reminders":value}}).catch(report)}/>}
      <SettingsRow icon={RefreshCw} title={busy?"Working…":"Check backup coverage"} disabled={busy}
        detail="Compare visible media with completed backup records and your cloud library." onPress={scan}/>
      {!!message&&<View style={{padding:16}}><Label muted size={13}>{message}</Label></View>}
      {review&&<View style={{padding:16,gap:12}}>
        <Label strong>{review.covered.length} backed up · {review.missing.length} without a current record</Label>
        <Label muted size={13}>{review.uploaded} uploaded · {review.skipped} already saved · {review.pending} pending · {review.failed} failed · {review.cancelled} cancelled</Label>
        {review.missing.slice(0,4).map(f=><Label key={f.uri} muted lines={1}>{f.name}</Label>)}
        <View style={[layout.row,{flexWrap:"wrap"}]}>
          {!!review.covered.length&&!!galleryStorage?.reviewLocal&&<Action small outline disabled={busy} icon={ShieldCheck} title="Verify copies" onPress={()=>list(true)}/>}
          {!!restore.length&&<Action small outline disabled={busy} icon={CloudDownload} title="Restore media"
            onPress={()=>ask({title:"Restore cloud media?",icon:CloudDownload,danger:false,confirmLabel:"Restore",
              message:`Download ${restore.length} cloud photos and videos (when included) totaling ${formatSize(size)} to Downloads. This includes all owned cloud media without a matching name and size in the scanned scope. Existing copies outside that scope may be duplicated. Mobile data may be used.`,
              onConfirm:()=>run(async()=>{await review.restoreFiles();set(undefined);return "Restore queued. Follow progress in Transfers."})})}/>}
        </View>
      </View>}
    </SettingsGroup>
    {files&&review&&<Sheet title="Verify cloud copies" close={()=>list(false)}>
      <Label muted size={13}>Each check reads the full cloud file and compares it with the original. This uses data. Only matching originals can be sent to Android Trash.</Label>
      {review.covered.slice(0,limit).map(j=><View key={j.id} style={{gap:6}}>
        <Label strong lines={1}>{j.file.name}</Label>
        <View style={[layout.row,{flexWrap:"wrap"}]}>
          <Action small outline icon={ShieldCheck} title={"Verify · "+formatSize(j.file.size)} onPress={()=>{
            list(false);void run(async()=>{await review.verify([j.id],false);return "Verified · "+j.file.name});
          }}/>
          {review.device&&Number(Platform.Version)>=30&&<Action small plain danger title="Free up space" icon={Trash2}
            onPress={()=>{list(false);ask({title:"Move the local copy to Trash?",message:"First verify "+j.file.name+" against the full cloud copy ("+formatSize(j.file.size)+"). Android will ask before moving the original to Trash. Space is reclaimed when Trash empties.",icon:Trash2,confirmLabel:"Verify first",
              onConfirm:()=>run(async()=>{await review.verify([j.id],true);set(undefined);return "Check Android Trash and scan again to refresh coverage."})})}}/>}
        </View>
      </View>)}
      {review.covered.length>limit&&<Action plain icon={RefreshCw} title="Show more" onPress={()=>show(n=>n+50)}/>}
    </Sheet>}
    {prompt&&<ConfirmationSheet {...prompt} onCancel={()=>ask(undefined)}/>}
  </>;
}
