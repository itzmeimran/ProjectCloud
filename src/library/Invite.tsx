import React,{useEffect,useState} from "react";
import {Lock,Copy,X} from "lucide-react-native";
import {Clipboard} from "react-native";
import {Action,Label,Field,Sheet} from "../ui";
import {api} from "../services/supabase";
import {invalidateLibrary} from "../services/library";
export function Invite({target,recipient,expiry}:{target:string;recipient?:string;expiry:string}){
 const [open,show]=useState(false);
 const [password,set]=useState("");
 const [status,message]=useState("");
 const [busy,wait]=useState(false);
 async function create(){
   if(!recipient||busy)return;
   const until=expiry?Date.parse(expiry):Date.now()+86400000;
   if(!Number.isFinite(until))return message("Check the expiration date.");
   wait(true);
   try{
     const {data,error}=await api.rpc("cloud_invite",{target,person:recipient,passphrase:password,deadline:new Date(until).toISOString()});
     if(error||!data)return message("Use a new recipient, a password of 12–72 bytes, and expiry within 30 days. Protected invitations require the updated service.");
     Clipboard.setString("cloudspace://invite/"+data);
     set("");message("One-time link copied. Send the password separately. Expires "+new Date(until).toLocaleString());
   }finally{wait(false)}
 }
 return <>
  <Action outline icon={Lock} title="Password-protected invitation" onPress={()=>show(!open)}/>
  {open&&<>
   <Label muted size={13}>Choose one new recipient above. This grants viewer access after redemption for 24 hours by default. Existing access is unchanged. Use this instead of Save access.</Label>
   <Field hint="Invitation password" value={password} onChangeText={set} secret/>
   <Action icon={Copy} title="Create and copy invitation" disabled={busy||!recipient||password.trim().length<12} onPress={create}/>
   <Action plain icon={X} title="Cancel all pending invitations for this item" disabled={busy} onPress={async()=>{
    const {error}=await api.rpc("cloud_cancel_invites",{target});message(error?"Could not cancel invitations":"Pending invitations cancelled");
   }}/>
   {!!status&&<Label muted>{status}</Label>}
  </>}
 </>
}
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
