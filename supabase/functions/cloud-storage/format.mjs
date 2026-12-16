const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function layout(owner, version, total, partSize = 32 * 1048576, segment = 1048576) {
  if (!uuid.test(owner) || !uuid.test(version) || !Number.isSafeInteger(total) || total < 0 ||
      !Number.isInteger(partSize) || partSize < 5 * 1048576 || partSize > 256 * 1048576 ||
      ![65536, 1048576].includes(segment)) throw Error("Invalid file layout");
  const count = Math.max(1, Math.ceil(total / partSize));
  if (count > 10000) throw Error("Too many parts");
  // Tink AES256-GCM-HKDF stream header (40 bytes), 16-byte tag per segment.
  const stored = n => n + 40 + 16 * Math.ceil((n + 40) / (segment - 16));
  const last = total - (count - 1) * partSize;
  const partBytes = n => {
    if (!Number.isInteger(n) || n < 1 || n > count) throw Error("Invalid part");
    return stored(n === count ? last : partSize);
  };
  return { owner, version, total, partSize, segment, count, partBytes,
    storedBytes: (count - 1) * stored(partSize) + stored(last) };
}
export const encode = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)));
export const decode = value => Uint8Array.from(atob(value), c => c.charCodeAt(0));

// Separate each file/version and layout even when the operator retains one root for many files.
async function wrappingKey(root, id, file) {
  const material = decode(root);
  if (material.length !== 32) throw Error("Invalid wrapping secret");
  try {
    const k = await crypto.subtle.importKey("raw", material, "HKDF", false, ["deriveKey"]);
    const utf8 = new TextEncoder();
    return await crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256",
      salt: utf8.encode(file.version), info: utf8.encode(
        ["cloudspace/wrap/1", id, file.owner, file.total, file.partSize, file.segment].join("/"))
    }, k, { name: "AES-KW", length: 256 }, false, ["wrapKey", "unwrapKey"]);
  } finally { material.fill(0); }
}
export async function seal(root, id, file, key) {
  const kek = await wrappingKey(root, id, file);
  return encode(await crypto.subtle.wrapKey("raw", key, kek, "AES-KW"));
}
export async function open(root, id, file, wrapped) {
  const kek = await wrappingKey(root, id, file);
  return crypto.subtle.unwrapKey("raw", decode(wrapped), kek, "AES-KW",
    { name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
}
export const generate = () => crypto.subtle.generateKey({name:"AES-GCM", length:256}, true, ["encrypt","decrypt"]);
export async function rotate(roots, current, target, file, wrapped) {
  return seal(roots[target], target, file, await open(roots[current], current, file, wrapped));
}
