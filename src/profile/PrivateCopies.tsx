import React,{useState,useEffect} from "react";
import {AppState,Platform,View} from "react-native";
import {Download,Lock,Plus,Trash2} from "lucide-react-native";
import {getDocumentAsync} from "expo-document-picker";
import {SettingsRow} from "./SettingsGroup";
import {useWorkspace,auth} from "../services/workspace";
import {nativeMedia} from "../media/native";
import {Action,Label,layout,Sheet,notify,report} from "../ui";
import {useConfirmation} from "../ConfirmationSheet";
type Copy={name:string;id:string};
export function PrivateCopies(){
 const owner=useWorkspace(s=>s.mediaAccount);
 const [rows,set]=useState<Copy[]>();
 const [busy,wait]=useState(false);
 const {confirm,confirmation}=useConfirmation();
 const open=!!rows;
 const protectedScreen=useWorkspace(s=>s.lockMinutes>=0||!!s.prefs["Private screen"]||!!s.personal.guards?.length);
 useEffect(()=>{
  if(!open)return;
  const sub=AppState.addEventListener("change",state=>{if(state==="background")set(undefined)});
  const timeout=setTimeout(()=>set(undefined),30000);
  return ()=>{clearTimeout(timeout);sub.remove();void nativeMedia?.screenPrivacy?.(protectedScreen).catch(()=>{})};
 },[open,protectedScreen]);
 if(!owner||!nativeMedia?.vault||Platform.OS!=="android"||Number(Platform.Version)<29)return null;
 async function run(action:string,id="",name=""){
  if(!owner||!nativeMedia?.vault||busy)return;
  wait(true);
  try{
    if(action==="add"){
      const result=await getDocumentAsync({copyToCacheDirectory:false,multiple:false});
      if(result.canceled)return;
      const file=result.assets[0];id=file.uri;name=file.name;
    }
    await auth.verifyDevice();
    if(useWorkspace.getState().mediaAccount!==owner)return;
    await nativeMedia.screenPrivacy?.(true);
    const entries=await nativeMedia.vault(owner,action,id,name);
    if(useWorkspace.getState().mediaAccount===owner&&AppState.currentState==="active")set(entries);
    if(action==="export")notify("Copy saved to Downloads");
  }catch(e){set(undefined);void nativeMedia?.screenPrivacy?.(protectedScreen).catch(()=>{});report(e)}finally{wait(false)}
 }
 return <>
  <SettingsRow title="Private vault" detail="Encrypted copies on this device" icon={Lock} disabled={busy} onPress={()=>run("list")}/>
  {rows&&<Sheet title="Private vault" close={()=>set(undefined)} dismissible={!busy}>
    <Label muted size={13}>Up to 8 MiB per file. Originals stay in place. These copies cannot be recovered after uninstalling, losing the device key or resetting your screen lock.</Label>
    <Action primary title="Add a private copy" icon={Plus} disabled={busy} onPress={()=>run("add")}/>
    {rows.map(f=><View key={f.id} style={layout.row}>
      <View style={{flex:1}}><Label lines={2}>{f.name}</Label></View>
      <Action iconOnly plain title="Export to Downloads" icon={Download} disabled={busy} onPress={()=>confirm("exportCopy","Export a readable copy?","This creates an unencrypted file in Downloads.",()=>void run("export",f.id))}/>
      <Action iconOnly plain danger title="Delete private copy" icon={Trash2} disabled={busy} onPress={()=>confirm("purge","Delete private copy?","This copy cannot be recovered.",()=>void run("delete",f.id))}/>
    </View>)}
    {confirmation}
  </Sheet>}
 </>
}
