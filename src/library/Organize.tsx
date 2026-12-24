import {VersionTools} from "./VersionTools";
import {LocalExport} from "./LocalExport";
import React,{useState} from "react";
import {Platform,Clipboard,TextInput,View} from "react-native";
import {Fingerprint,Pin,PinOff,Image,Copy,Check,PenLine} from "lucide-react-native";
import {Action,Label,layout,useColors,report,notify} from "../ui";
import {auth,useWorkspace,personalize} from "../services/workspace";
import {api} from "../services/supabase";
import {invalidateLibrary,visitedEntries} from "../services/library";
import {GalleryThumbnail} from "../media/GalleryThumbnail";
import {numbered,stem} from "./organizationRules";
import type {Entry} from "./model";
export function Organize({files,done}:{files:Entry[];done:()=>void}){
 const p=useWorkspace(s=>s.personal);
 const [edit,show]=useState(false);
 const input=React.useRef<React.ElementRef<typeof TextInput>>(null);
 const [busy,wait]=useState(false);
 const f=files[0],many=files.length>1,folder=f.kind==="folder";
 const [name,set]=useState(many?"":f.name);
 const c=useColors();
 if(files.some(v=>v.shared==="with"||v.deletionPending))return null;
 const guards=p.guards??[];const guarded=guards.includes(f.id);
 const pins=p.pins??[],pinned=pins.includes(f.id);
 const labels=files.map((v,i)=>many?numbered(name,v.name,i,v.kind==="folder"):name.trim());
 async function save(){
   if(busy||!name.trim())return;
   wait(true);
   try{
    const result=many?await api.rpc("cloud_rename_batch",{ids:files.map(v=>v.id),labels}):
      await api.rpc("cloud_manage",{op:"rename",ids:[f.id],label:labels[0]});
    if(result.error)throw Error(result.error.message);
    invalidateLibrary();done();notify(many?"Items renamed":"Renamed");
   }catch(e){report(e)}finally{wait(false)}
 }
 return <View style={{gap:6}}>
  <View style={[layout.row,{flexWrap:"wrap"}]}>
   <Action plain small icon={PenLine} title={many?"Bulk rename":"Rename"} onPress={()=>show(!edit)}/>
   {!many&&folder&&Platform.OS==="android"&&<Action small plain icon={Fingerprint} title={guarded?"Remove folder and album lock":"Lock folder and hide album"} onPress={async()=>{
     try{await auth.verifyDevice();await personalize(v=>({...v,guards:guarded?guards.filter(id=>id!==f.id):[...guards,f.id]}));done()}catch(e){report(e)}
   }}/>}
   {!many&&folder&&<Action small plain icon={pinned?PinOff:Pin} title={pinned?"Unpin":"Pin folder"} onPress={()=>personalize(v=>({...v,pins:pinned?pins.filter(id=>id!==f.id):[f.id,...pins]})).then(done).catch(report)}/>}
   {!many&&f.kind==="image"&&<Action small plain icon={Image} title="Use as album cover" onPress={()=>personalize(v=>({...v,covers:{...v.covers,[f.parent??"root"]:f.id}})).then(()=>{done();notify("Album cover updated")}).catch(report)}/>}
  </View>
  {!many&&<VersionTools key={f.id} file={f} done={done}/>}
  {!many&&<LocalExport file={f} done={done}/>}
  {edit&&<>
    <TextInput accessibilityLabel={many?"Filename prefix":"Filename"} placeholder="Prefix" placeholderTextColor={c.muted} value={name} autoFocus
      ref={input} onFocus={()=>{if(!many)input.current?.setSelection(0,stem(name,folder).length)}} onChangeText={set} onSubmitEditing={save}
      style={{color:c.ink,padding:12,borderRadius:12,backgroundColor:c.tint}}/>
    {many&&<Label muted size={12}>{labels.slice(0,3).join(" · ")} ({labels.length} items)</Label>}
    <Action primary disabled={busy||!name.trim()} icon={Check} title="Save names" onPress={save}/>
  </>}
 </View>
}
export function Location({file,path}:{file:Entry;path:{id:string;name:string}[]}){
 const text=["My files",...path.filter(v=>v.id!==file.id).map(v=>v.name),file.name].join(" / ");
 return <View style={{gap:6}}>
  {file.shared!=="with" && (!file.parent||path.length>0) && <><Label muted size={13}>{text}</Label>
  <Action small plain icon={Copy} title="Copy path" onPress={()=>{Clipboard.setString(text);notify("Path copied")}}/></>}
  {!!file.sharingSummary&&<Action small plain icon={Copy} title="Copy sharing details" onPress={()=>{Clipboard.setString(file.sharingSummary!);notify("Sharing details copied")}}/>}
 </View>
}
export function AlbumCover({folder,fallback}:{folder:string;fallback:React.ReactNode}){
 const id=useWorkspace(s=>s.personal.covers?.[folder]);
 const account=useWorkspace(s=>s.mediaAccount);
 const [file,set]=useState<Entry>();
 React.useEffect(()=>{
  if(!id||!account)return;
  const controller=new AbortController();
  visitedEntries(account,[id],controller.signal).then(rows=>{if(!controller.signal.aborted)set(rows[0])}).catch(()=>{});
  return ()=>controller.abort();
 },[account,id]);
 return account&&file&&file.id===id&&file.owner===account&&(file.parent??"root")===folder?<View style={{width:32,height:32,overflow:"hidden",borderRadius:8}}>
 <GalleryThumbnail owner={account} file={file} square edge={128} icon={fallback}/></View>:<>{fallback}</>
}
