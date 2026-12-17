import { decode, encode } from "./format.mjs";

export async function signJob(root:string, message:string) {
  const material=await crypto.subtle.importKey("raw",decode(root),"HKDF",false,["deriveKey"]);
  const utf=new TextEncoder();
  const key=await crypto.subtle.deriveKey({name:"HKDF",hash:"SHA-256",
    salt:utf.encode("CloudSpace"),info:utf.encode("verification-worker-v1")},material,
    {name:"HMAC",hash:"SHA-256",length:256},false,["sign"]);
  return encode(await crypto.subtle.sign("HMAC",key,utf.encode(message)));
}

// The channel carries an empty wake-up signal. Job details still require a signed claim.
export async function verifierTopic(root: string) {
  const tag = await signJob(root, "cloudspace/verifier/wake/v1");
  return "verify-" + tag.replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}
