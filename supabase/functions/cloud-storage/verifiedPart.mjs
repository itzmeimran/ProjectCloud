// Decode the Tink AES256-GCM-HKDF streaming format produced by EncryptedPart.java.
// Size and associated data come exclusively from the authenticated reservation.
/** @param {{ first: number, end: number, header: Uint8Array | null } | null} [window] */
export async function readAuthenticatedPart(body, file, number, rawKey, consume, window = null) {
  const length = file.partBytes(number);
  const reader = body.getReader();
  let buffered = new Uint8Array(0);
  async function readExact(size) {
    const result = new Uint8Array(size);
    let written = 0;
    while (written < size) {
      if (!buffered.length) {
        const chunk = await reader.read();
        if (chunk.done) throw Error("Incomplete storage part");
        buffered = chunk.value;
        continue;
      }
      const count = Math.min(buffered.length, size - written);
      result.set(buffered.subarray(0, count), written);
      written += count;
      buffered = buffered.subarray(count);
    }
    return result;
  }
  try {
    const first = window?.first ?? 0;
    const end = window?.end ?? length;
    const header = window?.header ?? await readExact(40);
    if (header[0] !== header.length) throw Error("Invalid storage part header");
    const info = new TextEncoder().encode(["cloudspace",1,file.owner,file.version,file.total,file.partSize,file.segment,number].join("/"));
    const material = await crypto.subtle.importKey("raw",rawKey,"HKDF",false,["deriveKey"]);
    const key = await crypto.subtle.deriveKey({name:"HKDF",hash:"SHA-256",salt:header.subarray(1,33),info},material,
      {name:"AES-GCM",length:256},false,["decrypt"]);
    const iv = new Uint8Array(12);
    iv.set(header.subarray(33));
    const index = new DataView(iv.buffer);
    let remaining = end - (first ? first * file.segment : header.length);
    let plainBytes = 0;
    for (let segment = first; remaining > 0; segment++) {
      const count = Math.min(remaining, file.segment - (segment === 0 ? header.length : 0));
      const frame = await readExact(count);
      remaining -= count;
      index.setUint32(7,segment,false);
      iv[11] = remaining === 0 && end === length ? 1 : 0;
      const plain = new Uint8Array(await crypto.subtle.decrypt({name:"AES-GCM",iv},key,frame));
      try { plainBytes += plain.length; consume(plain); } finally { plain.fill(0); }
    }
    if (buffered.length || !(await reader.read()).done ||
        plainBytes !== (end === length ? Math.min(file.partSize,file.total-(number-1)*file.partSize)
          : end - 40 - 16 * (end / file.segment)) - Math.max(0, first * (file.segment - 16) - 40)) throw Error("Storage part length mismatch");
  } finally {
    await reader.cancel().catch(()=>{});
    reader.releaseLock();
  }
}

export function verifiedMime(bytes) {
  const hex = Array.from(bytes.subarray(0,16), b=>b.toString(16).padStart(2,"0")).join("");
  for (const [prefix,mime] of [["89504e470d0a1a0a","image/png"],["ffd8ff","image/jpeg"],
    ["474946383761","image/gif"],["474946383961","image/gif"],["255044462d","application/pdf"],["664c6143","audio/flac"]]) {
    if (hex.startsWith(prefix)) return mime;
  }
  if (hex.startsWith("52494646") && hex.slice(16,24)==="57454250") return "image/webp";
  if (hex.startsWith("52494646") && hex.slice(16,24)==="57415645") return "audio/wav";
  if (hex.length===32 && parseInt(hex.slice(0,8),16)>=16 && hex.slice(8,16)==="66747970") {
    const brand = String.fromCharCode(...bytes.subarray(8,12));
    return ({heic:"image/heic",heix:"image/heic",avif:"image/avif","M4A ":"audio/mp4",
      "M4V ":"video/mp4",isom:"application/mp4",iso2:"application/mp4",mp41:"application/mp4",mp42:"application/mp4"})[brand] ?? "application/octet-stream";
  }
  return "application/octet-stream";
}
