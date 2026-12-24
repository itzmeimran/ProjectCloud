import React,{useEffect,useState} from "react";
import {Lock} from "lucide-react-native";
import {Action,Label,Field,Sheet} from "../ui";
import {api} from "../services/supabase";
import {invalidateLibrary} from "../services/library";
// Continue to honor invitations issued before per-open file passwords.
export function Redeem({ticket,close,accepted}:{ticket:string;close:()=>void;accepted:(id:string)=>void}){
 const [password,set]=useState("");
 const [busy,wait]=useState(false);
 const [error,fail]=useState(false);
 async function redeem(){
  if(busy)return;
  wait(true);
  try{
   const {data,error}=await api.rpc("cloud_accept_invite",{ticket,passphrase:password});
   if(error||!data)return fail(true);
   invalidateLibrary();accepted(data);
  }finally{wait(false)}
 }
 return <Sheet title="Private invitation" close={close} dismissible={!busy}>
 <Label muted>Sign in as the invited recipient and enter the password provided by the sender.</Label>
 <Field hint="Invitation password" secret value={password} onChangeText={set}/>
 {error&&<Label muted>Check the password, account and expiration. Five failed attempts disable the link.</Label>}
 <Action primary icon={Lock} title="Unlock invitation" disabled={busy||!password} onPress={redeem}/>
 </Sheet>
}
export function useMinute(){
 const [now,tick]=useState(Date.now);
 useEffect(()=>{const id=setInterval(()=>tick(Date.now()),60000);return ()=>clearInterval(id)},[]);
 return now;
}
export function expiryLabel(date:string,now:number){
 const minutes=Math.ceil((Date.parse(date)-now)/60000);
 return minutes<=0?"Expired":minutes>=1440?Math.floor(minutes/1440)+"d left":minutes>=60?Math.floor(minutes/60)+"h "+minutes%60+"m left":minutes+"m left";
}
