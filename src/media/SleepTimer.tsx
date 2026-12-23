import React,{useEffect,useState} from "react";
import {Timer,X} from "lucide-react-native";
import {View} from "react-native";
import {Action,Label,Sheet,layout} from "../ui";
import type {VideoPlayer} from "expo-video";
import {create} from "zustand";
const sleep=create<{player?:VideoPlayer;until?:number}>(()=>({}));
export function useSleep(player?:VideoPlayer){
 useEffect(()=>{
   if(!player)return;
   let timer:ReturnType<typeof setTimeout>|undefined;
   const update=()=>{
     clearTimeout(timer);
     const state=sleep.getState();
     if(state.player===player && state.until)timer=setTimeout(()=>{
       if(sleep.getState()===state){player.pause();sleep.setState({},true)}
     },Math.max(0,state.until-Date.now()));
   };
   update();
   const unsubscribe=sleep.subscribe(update);
   return ()=>{clearTimeout(timer);unsubscribe();if(sleep.getState().player===player)sleep.setState({},true)};
 },[player]);
}
export function SleepTimer({player,compact}:{player:VideoPlayer;compact?:boolean}){
 const until=sleep(s=>s.player===player?s.until:undefined);
 const [visible,show]=useState(false);
 const options=<View style={{gap:8}}>
   <Label strong>{until?"Pause at "+new Date(until).toLocaleTimeString():"Sleep timer"}</Label>
   <View style={[layout.row,{flexWrap:"wrap"}]}>
     {[15,30,60,0].map(n=><Action key={n} small outline title={n?n+" min":"Off"} icon={n?Timer:X} onPress={()=>{
       sleep.setState(n?{player,until:Date.now()+n*60000}:{},true);show(false)
     }}/>)}
   </View></View>;
 return compact?<><Action small plain iconOnly icon={Timer} title="Sleep timer" onPress={()=>show(true)}/>
 {visible&&<Sheet title="Playback" close={()=>show(false)}>{options}</Sheet>}</>:options;
}
