import { S3Client, CreateMultipartUploadCommand, UploadPartCommand, ListPartsCommand,
  CompleteMultipartUploadCommand, AbortMultipartUploadCommand, GetObjectCommand,
  HeadObjectCommand, CopyObjectCommand, UploadPartCopyCommand, PutObjectCommand, ListMultipartUploadsCommand, DeleteObjectCommand, ListObjectVersionsCommand
} from "npm:@aws-sdk/client-s3@3.922.0";
import { getSignedUrl } from "npm:@aws-sdk/s3-request-presigner@3.922.0";
const Bucket = "project-cloud";
const client = new S3Client({region:"eu-central-003",endpoint:"https://s3.eu-central-003.backblazeb2.com",
  forcePathStyle:true, requestChecksumCalculation:"WHEN_REQUIRED",responseChecksumValidation:"WHEN_REQUIRED",
  credentials:{accessKeyId:Deno.env.get("B2_KEY_ID")!,secretAccessKey:Deno.env.get("B2_APPLICATION_KEY")!}});
export async function pending(Key:string) {
  let KeyMarker: string | undefined, UploadIdMarker: string | undefined;
  const found:string[] = [];
  do {
    const r = await client.send(new ListMultipartUploadsCommand({Bucket,Prefix:Key,KeyMarker,UploadIdMarker}));
    for (const u of r.Uploads ?? []) if (u.Key === Key && u.UploadId) found.push(u.UploadId);
    if (!r.IsTruncated) break;
    KeyMarker = r.NextKeyMarker; UploadIdMarker = r.NextUploadIdMarker;
    if (!KeyMarker) throw Error("Incomplete listing");
  } while (true);
  return found;
}
export async function initiate(Key:string, version:string) {
  const ids = await pending(Key);
  if (ids.length > 1) throw Error("Conflicting multipart sessions");
  if (ids.length) return ids[0];
  const r = await client.send(new CreateMultipartUploadCommand({Bucket, Key, ServerSideEncryption:"AES256",
    Metadata:{"cloud-version":version},ContentType:"application/octet-stream"}));
  if (!r.UploadId) throw Error("Missing upload id");
  return r.UploadId;
}
export async function parts(Key:string, UploadId:string) {
  const result = [];
  let PartNumberMarker: string | undefined;
  do {
    const r = await client.send(new ListPartsCommand({Bucket,Key,UploadId,PartNumberMarker}));
    result.push(...(r.Parts ?? []));
    if (!r.IsTruncated) break;
    PartNumberMarker = r.NextPartNumberMarker;
    if (!PartNumberMarker) throw Error("Incomplete part listing");
  } while (true);
  return result;
}
export const signPart = (Key:string, UploadId:string, PartNumber:number, ContentLength:number, expiresIn:number) =>
  getSignedUrl(client,new UploadPartCommand({Bucket,Key,UploadId,PartNumber,ContentLength}),{expiresIn});
export const signRead = (Key:string, VersionId:string, expiresIn:number) =>
  getSignedUrl(client,new GetObjectCommand({Bucket,Key,VersionId}),{expiresIn});

// Only used after a charged, server-generated reservation has committed.
export async function putThumbnail(Key:string, id:string, data:Uint8Array) {
  if (!internalKey.test(Key) || !Key.endsWith("/thumbnails/"+id+".enc") || data.length>32824)
    throw Error("Invalid thumbnail destination");
  const response = await client.send(new PutObjectCommand({Bucket, Key, Body:data,
    ServerSideEncryption:"AES256", Metadata:{"cloud-version":id}, ContentType:"application/octet-stream"}));
  if (!response.VersionId) throw Error("Missing provider receipt");
  const copy = await client.send(new GetObjectCommand({Bucket, Key, VersionId:response.VersionId}));
  if (copy.Metadata?.["cloud-version"] !== id || copy.ContentLength !== data.length ||
      copy.VersionId !== response.VersionId || !copy.Body) throw Error("Invalid thumbnail receipt");
  const bytes = await copy.Body.transformToByteArray();
  if (bytes.length !== data.length || !bytes.every((b,i) => b===data[i])) throw Error("Thumbnail readback failed");
  return response.VersionId;
}
export async function existing(Key:string, version:string, expected:number) {
  try {
    const r = await client.send(new HeadObjectCommand({Bucket,Key}));
    if (!r.VersionId || r.Metadata?.["cloud-version"] !== version || r.ContentLength !== expected)
      throw Error("Object evidence mismatch");
    return r.VersionId;
  } catch (e) { if ((e as {$metadata?:{httpStatusCode:number}}).$metadata?.httpStatusCode === 404) return null; throw e; }
}
export async function complete(Key:string, UploadId:string, list:Awaited<ReturnType<typeof parts>>) {
  await client.send(new CompleteMultipartUploadCommand({Bucket,Key,UploadId,MultipartUpload:{
    Parts:list.map(({PartNumber,ETag})=>({PartNumber,ETag}))}}));
}
const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const fileKey = new RegExp(`^(?:uploads/${uuid}|users/${uuid}/objects/${uuid}|users/${uuid}/files/${uuid}\\.enc)$`);
const thumbnailKey = new RegExp(`^users/${uuid}/thumbnails/${uuid}\\.enc$`);
// Only invoke after the database marks the exact generated locator terminal and all leases expire.
export async function cleanup(Key:string) {
  if (!fileKey.test(Key) && !thumbnailKey.test(Key) && !internalKey.test(Key) &&
      !new RegExp(`^${uuid}/[.]projectcloud/vault/${uuid}[.]enc$`).test(Key)) throw Error("Invalid locator");
  for (const UploadId of await pending(Key))
    await client.send(new AbortMultipartUploadCommand({Bucket,Key,UploadId}));
  let KeyMarker: string | undefined, VersionIdMarker: string | undefined;
  do {
    const r = await client.send(new ListObjectVersionsCommand({Bucket,Prefix:Key,KeyMarker,VersionIdMarker}));
    for (const v of [...r.Versions ?? [], ...r.DeleteMarkers ?? []]) if (v.Key === Key && v.VersionId)
      await client.send(new DeleteObjectCommand({Bucket,Key,VersionId:v.VersionId}));
    if (!r.IsTruncated) break;
    KeyMarker = r.NextKeyMarker; VersionIdMarker = r.NextVersionIdMarker;
    if (!KeyMarker) throw Error("Incomplete version listing");
  } while (true);
  const check = await client.send(new ListObjectVersionsCommand({Bucket,Prefix:Key}));
  if ([...check.Versions ?? [], ...check.DeleteMarkers ?? []].some(v=>v.Key===Key) ||
      (await pending(Key)).length) throw Error("Cleanup pending");
}

// Delete only the immutable version authorized by the permanent deletion queue.
export async function purgeVersion(Key:string,VersionId:string) {
  if (!(fileKey.test(Key) || mirrorKey(Key)) || !VersionId) throw Error("Invalid deletion receipt");
  await retireVersion(Key, VersionId);
}

export async function retireVersion(Key:string,VersionId:string) {
  if (!(fileKey.test(Key) || mirrorKey(Key) || thumbnailKey.test(Key)) || !VersionId) throw Error("Invalid deletion receipt");
  const present=async()=>{
    let KeyMarker: string | undefined, VersionIdMarker: string | undefined;
    for (;;) {
      const result=await client.send(new ListObjectVersionsCommand({Bucket,Prefix:Key,KeyMarker,VersionIdMarker}));
      if(result.Versions?.some(v=>v.Key===Key && v.VersionId===VersionId)) return true;
      if(!result.IsTruncated || result.NextKeyMarker !== Key) return false;
      KeyMarker=result.NextKeyMarker;
      VersionIdMarker=result.NextVersionIdMarker;
      if(!VersionIdMarker) throw Error("Incomplete version inventory");
    }
  };
  if(await present()) await client.send(new DeleteObjectCommand({Bucket,Key,VersionId}));
  if(await present()) throw Error("Version deletion pending");
}


const ownerRoot = new RegExp(`^${uuid}$`);
const internalKey = new RegExp(`^${uuid}/\\.projectcloud/(?:uploads/${uuid}|thumbnails/${uuid}\\.enc)$`);
function mirrorKey(key: string) {
  const [owner, ...names] = key.split("/");
  return (ownerRoot.test(owner) && names.length > 0 &&
    new TextEncoder().encode(key).length <= 1024 &&
    names.every(name => name && name !== "." && name !== ".." && !/[\\\x00-\x1f\x7f]/.test(name)));
}

export type PathJob = {
  id: string; owner_id: string; item_id: string; kind: "file" | "folder" | "thumbnail";
  source: string | null; receipt: string | null; destination: string | null; bytes: number;
};

async function copiedVersion(Key: string, job: PathJob) {
  try {
    const head = await client.send(new HeadObjectCommand({Bucket, Key}));
    if (head.Metadata?.["path-job"] !== job.id) return null;
    if (!head.VersionId || head.ContentLength !== Number(job.bytes)) throw Error("Invalid path copy");
    return head.VersionId;
  } catch (e) {
    if ((e as {$metadata?:{httpStatusCode:number}}).$metadata?.httpStatusCode === 404) return null;
    throw e;
  }
}

// A durable job owns its destination until publication. Advance large copies
// one server-side part per claim so a retry never restarts a whole large file.
export async function copyPath(job: PathJob, abandoned: boolean) {
  const Key = job.destination;
  if (job.source) {
    const source = job.source;
    const ownedMirror = source.startsWith(job.owner_id + "/") && mirrorKey(source);
    const legacy = job.kind === "thumbnail"
      ? source === `users/${job.owner_id}/thumbnails/${job.item_id}.enc`
      : job.kind === "file" && (source === `users/${job.owner_id}/objects/${job.item_id}` ||
          source === `users/${job.owner_id}/files/${job.item_id}.enc` ||
          (source.startsWith("uploads/") && fileKey.test(source)));
    if (!ownedMirror && !legacy) throw Error("Invalid source path");
  }
  if (!Key) return {done:true, version:null};
  if (!mirrorKey(Key) || !Key.startsWith(job.owner_id + "/")) throw Error("Invalid bucket path");
  const recovered = await copiedVersion(Key, job);
  if (recovered) return {done:true, version:recovered};
  if (abandoned) {
    for (const UploadId of await pending(Key)) await client.send(new AbortMultipartUploadCommand({Bucket,Key,UploadId}));
    return {done:true, version:null};
  }
  const target = {Bucket, Key, ServerSideEncryption:"AES256" as const,
    Metadata:{"path-job":job.id,"cloud-version":job.item_id}, ContentType:"application/octet-stream"};
  if (job.kind === "folder") {
    await client.send(new PutObjectCommand({...target,Body:new Uint8Array()}));
  } else {
    if (!job.source || !job.receipt) throw Error("Missing source receipt");
    const CopySource = Bucket + "/" + job.source.split("/").map(encodeURIComponent).join("/") +
      "?versionId=" + encodeURIComponent(job.receipt);
    if (Number(job.bytes) <= 512 * 1024 * 1024) {
      await client.send(new CopyObjectCommand({...target, CopySource, MetadataDirective:"REPLACE"}));
    } else {
      const sessions = await pending(Key);
      if (sessions.length > 1) throw Error("Conflicting path copy sessions");
      const UploadId = sessions[0] ?? (await client.send(new CreateMultipartUploadCommand(target))).UploadId;
      if (!UploadId) throw Error("Missing path copy session");
      const done = await parts(Key, UploadId);
      const size = Math.max(128 * 1024 * 1024, Math.ceil(Number(job.bytes) / 10000));
      const start = done.length * size;
      if (start < Number(job.bytes)) {
        await client.send(new UploadPartCopyCommand({Bucket,Key,UploadId,CopySource,
          PartNumber:done.length+1,CopySourceRange:`bytes=${start}-${Math.min(start+size,Number(job.bytes))-1}`}));
        return {done:false, version:null};
      }
      await complete(Key, UploadId, done);
    }
  }
  const version = await copiedVersion(Key, job);
  if (!version) throw Error("Path copy unverified");
  return {done:true, version};
}


export const stagedKey = (owner:string, version:string, part:number) =>
  owner+"/.projectcloud/parts/"+version+"/"+part+".enc";
const stagedPath = /^[0-9a-f-]{36}\/\.projectcloud\/parts\/[0-9a-f-]{36}\/[1-9][0-9]{0,4}\.enc$/;
export function signStaged(Key:string, ContentLength:number, expiresIn:number) {
  if (!stagedPath.test(Key)) throw Error("Invalid staging key");
  return getSignedUrl(client,new PutObjectCommand({Bucket,Key,ContentLength}),{expiresIn});
}
export function signStagedRead(Key:string) {
  if (!stagedPath.test(Key)) throw Error("Invalid staging key");
  return getSignedUrl(client,new GetObjectCommand({Bucket,Key}),{expiresIn:180});
}

// Only the service can write the final key. A retry after a lost commit
// must recover the same verified source, even if the PUT URL was reused.
export async function publishSingle(Key:string,owner:string,id:string,size:number,sourceVersion:string) {
  if (!sourceVersion || Key!==owner+"/.projectcloud/uploads/"+id || !internalKey.test(Key))
    throw Error("Invalid single-part destination");
  const source=stagedKey(owner,id,1);
  const receipt=async()=>{
    const head=await client.send(new HeadObjectCommand({Bucket,Key}));
    if (!head.VersionId || head.ContentLength!==size || head.Metadata?.["cloud-version"]!==id ||
        head.Metadata?.["staged-version"]!==sourceVersion) throw Error("Single-part receipt mismatch");
    return head.VersionId;
  };
  try { return await receipt(); }
  catch (e) { if ((e as {$metadata?:{httpStatusCode:number}}).$metadata?.httpStatusCode!==404) throw e; }
  const copy=await client.send(new CopyObjectCommand({Bucket,Key,ServerSideEncryption:"AES256",
    CopySource:Bucket+"/"+source+"?versionId="+encodeURIComponent(sourceVersion),
    MetadataDirective:"REPLACE",ContentType:"application/octet-stream",
    Metadata:{"cloud-version":id,"staged-version":sourceVersion}}));
  const version=await receipt();
  if (copy.VersionId && copy.VersionId!==version) throw Error("Unexpected copy version");
  return version;
}
export async function stagedVersion(Key:string,size:number) {
  if (!stagedPath.test(Key)) throw Error("Invalid staging key");
  const head=await client.send(new HeadObjectCommand({Bucket,Key}));
  if (!head.VersionId || head.ContentLength!==size) throw Error("Incomplete staging object");
  return head.VersionId;
}
export async function copyStaged(Key:string,UploadId:string,PartNumber:number,source:string,version:string) {
  if (!stagedPath.test(source) || !version) throw Error("Missing verified source");
  const result=await client.send(new UploadPartCopyCommand({Bucket,Key,UploadId,PartNumber,
    CopySource:Bucket+"/"+source+"?versionId="+encodeURIComponent(version)}));
  if (!result.CopyPartResult?.ETag) throw Error("Missing copy receipt");
  return result.CopyPartResult.ETag;
}
export async function clearStaged(Key:string) {
  if (!stagedPath.test(Key)) throw Error("Invalid staging key");
  // Always list from the beginning after deleting a page; a signed PUT may have been retried.
  const page=await client.send(new ListObjectVersionsCommand({Bucket,Prefix:Key,MaxKeys:100}));
  for (const v of [...page.Versions??[],...page.DeleteMarkers??[]]) {
    if (v.Key===Key && v.VersionId) await client.send(new DeleteObjectCommand({Bucket,Key,VersionId:v.VersionId}));
  }
  return !page.IsTruncated;
}
