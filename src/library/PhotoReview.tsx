import React,{useEffect,useState} from "react";
import {View} from "react-native";
import {Images,MapPin,ScanEye} from "lucide-react-native";
import {requireOptionalNativeModule} from "expo-modules-core";
import {Action,ButtonSurface,Label,layout,Sheet,useColors} from "../ui";
import {GalleryThumbnail} from "../media/GalleryThumbnail";
import {useWorkspace} from "../services/workspace";
import {photoLocation} from "../services/libraryQueue";
import {photoGroups,placeKey,type Analysis,type PhotoSample} from "./photoGroups";
import type {Entry} from "./model";

const engine=requireOptionalNativeModule<{analyzePhoto?(account:string,id:string):Promise<Analysis>}>("CloudStorage");
type Group={name:string;files:Entry[]};
export function PhotoReview({files,open,close}:{files:Entry[];open:(file:Entry,group:Entry[])=>void;close:()=>void}){
  const account=useWorkspace(s=>s.mediaAccount);
  const [mode,choose]=useState<"quality"|"places">("quality");
  const [result,set]=useState<{message:string;groups:Group[]}>({message:"Checking photos…",groups:[]});
  const c=useColors();
  useEffect(()=>{
    if(!account)return;
    let active=true;
    const owner=account;
    const rows=new Map(files.filter(f=>f.kind==="image"&&!f.shared&&!f.trashed&&!f.deletionPending).map(f=>[f.id,f]));
    const jobs=useWorkspace.getState().jobs.filter(j=>j.status==="Complete"&&rows.has(j.file.id));
    async function run(){
      const samples:PhotoSample[]=[];
      const places=new Map<string,Entry[]>();
      const seen=new Set<string>();
      for(const job of jobs){
        if(!active)return;
        const f=rows.get(job.file.id)!;
        if(seen.has(f.id))continue;
        try{
          if(mode==="places"){
            const key=placeKey(await photoLocation(owner,job.id));
            if(!key)continue;
            const group=places.get(key)??[];
            group.push(f);places.set(key,group);
          }else{
            if(!engine?.analyzePhoto)break;
            const sample=await engine.analyzePhoto(owner,job.id);
            samples.push({...sample,file:f});
          }
          seen.add(f.id);
        }catch{continue}
      }
      if(!active)return;
      const groups:Group[]=mode==="places"?Array.from(places,([name,files])=>({name,files})):
        photoGroups(samples).map((files,i)=>({name:"Similar set "+(i+1)+" · sharpest first",files}));
      const soft=samples.filter(s=>s.sharpness<40).map(s=>s.file);
      if(soft.length)groups.push({name:"Possibly blurry or low detail",files:soft});
      set({groups,message:seen.size+" readable photos · "+(groups.length?groups.length+" groups":"No matches")});
    }
    void run();
    return ()=>{active=false};
  },[account,files,mode]);
  return <Sheet title="Photo review" close={close}>
    <View style={[layout.row,{flexWrap:"wrap"}]}>
      {(["quality","places"] as const).map(key=><Action key={key} small outline={mode!==key} icon={key==="quality"?ScanEye:MapPin}
        title={key==="quality"?"Similar and blurry":"Places"} onPress={()=>{if(key!==mode){set({message:"Checking…",groups:[]});choose(key)}}}/>)}
    </View>
    <Label muted size={13}>Checks locally readable originals in the loaded photos. Suggestions stay on this device. Places uses available GPS tags rounded to 0.01°.</Label>
    <Label strong>{result.message}</Label>
    {account&&result.groups.map(group=><View key={group.name} style={{gap:8}}>
      <Label strong size={14}>{group.name}</Label>
      <View style={[layout.row,{flexWrap:"wrap"}]}>{group.files.map(file=><ButtonSurface key={file.id} accessibilityLabel={file.name}
        onPress={()=>{close();open(file,group.files)}} style={{height:78,width:78,borderRadius:12,overflow:"hidden"}}>
        <GalleryThumbnail file={file} owner={account} edge={128} square icon={<Images size={22} color={c.muted}/>}/>
      </ButtonSurface>)}</View>
    </View>)}
  </Sheet>
}
