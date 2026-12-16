import { S3Client, CreateMultipartUploadCommand, UploadPartCommand, ListPartsCommand,
  CompleteMultipartUploadCommand, AbortMultipartUploadCommand, GetObjectCommand,
  HeadObjectCommand, ListMultipartUploadsCommand, DeleteObjectCommand, ListObjectVersionsCommand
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
const fileKey = new RegExp(`^(?:uploads/${uuid}|users/${uuid}/objects/${uuid})$`);
const thumbnailKey = new RegExp(`^users/${uuid}/thumbnails/${uuid}\\.enc$`);
// Only invoke after the database marks the exact generated locator terminal and all leases expire.
export async function cleanup(Key:string) {
  if (!fileKey.test(Key) && !thumbnailKey.test(Key)) throw Error("Invalid locator");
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
  if (!fileKey.test(Key) || !VersionId) throw Error("Invalid deletion receipt");
  const present=async()=>{
    const result=await client.send(new ListObjectVersionsCommand({Bucket,Prefix:Key}));
    if(result.IsTruncated) throw Error("Ambiguous version inventory");
    return result.Versions?.some(v=>v.Key===Key && v.VersionId===VersionId);
  };
  if(await present()) await client.send(new DeleteObjectCommand({Bucket,Key,VersionId}));
  if(await present()) throw Error("Version deletion pending");
}
