import test from "node:test";
import assert from "node:assert/strict";
import {backupReview} from "../src/library/backupReview";
import {makeEntry} from "../src/library/model";
import {photoGroups,placeKey} from "../src/library/photoGroups";
import type {Transfer} from "../src/services/workspace";

test("backup coverage ignores stale receipts and avoids repeat downloads",()=>{
  const item={id:"2",name:"photo.jpg",uri:"content://image",mime:"image/jpeg",modified:100,size:3};
  const file={...makeEntry(item.name,"image",null,3),uri:item.uri,backupVersion:"3:100"};
  const job:Transfer={id:"1",direction:"Upload",file,status:"Complete",progress:100};
  assert.equal(backupReview([item],[job],[]).missing.length,1);
  assert.equal(backupReview([{...item,modified:101}],[job],[file]).missing.length,1);
  const result=backupReview([item,item],[{...job,alreadyBackedUp:true}],[file]);
  assert.equal(result.skipped,1);
  assert.equal(result.restore.length,0);
  assert.equal(backupReview([],[{...job,direction:"Download",status:"Running"}],[file]).restore.length,0);
});
test("photo suggestions rank sharper similar frames and ignore invalid GPS",()=>{
  const a={file:makeEntry("a","image",null,1),aspect:1,hash:"01".repeat(32),sharpness:10};
  const b={...a,file:{...a.file,name:"b"},sharpness:99};
  assert.deepEqual(photoGroups([a,b,{...a,hash:"00".repeat(32)}]),[[b.file,a.file]]);
  assert.equal(placeKey([1.124,3.204]),"1.12, 3.20");
  assert.equal(placeKey([91,0]),undefined);
});
