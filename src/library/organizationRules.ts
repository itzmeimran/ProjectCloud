export function stem(name:string,folder=false){
 const dot=name.lastIndexOf(".");
 return folder||dot<=0?name:name.slice(0,dot);
}
export function numbered(prefix:string,name:string,index:number,folder:boolean){
 return prefix.trim()+" "+String(index+1).padStart(3,"0")+name.slice(stem(name,folder).length);
}
export function monthRange(value:string){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(value))return;
 const [year,month]=value.split("-").map(Number);
 if(year<1900 || year>9999)return;
 return {from:new Date(year,month-1,1).getTime(),to:new Date(year,month,0).getTime(),range:0};
}

export function extensionQuery(query:string){
 const value=query.trim().toLowerCase();
 return /^\.[a-z0-9]+$/.test(value)?value:"";
}
