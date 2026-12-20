import { api } from "../services/supabase";
import { readPhoto } from "./photo";

export const photoTypes: Record<string, "image/jpeg" | "image/png" | "image/webp" | undefined> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};
export type PhotoType = NonNullable<(typeof photoTypes)[string]>;
export const maxPhotoBytes = 10 * 1024 * 1024;
export const photoUrlLifetime = 600;

const photos = () => api.storage.from("cloud-profile-photos");
const path = (account: string) => account + "/avatar";

export async function getProfilePhoto(account: string) {
  const { data, error } = await photos().createSignedUrl(path(account), photoUrlLifetime);
  if (error) throw error;
  return data.signedUrl;
}

export async function uploadProfilePhoto(account: string, uri: string, contentType: PhotoType) {
  const bytes = await readPhoto(uri);
  if (!bytes.byteLength || bytes.byteLength > maxPhotoBytes)
    throw Error("Choose a JPG, PNG or WebP up to 10 MB.");
  const { error } = await photos().upload(path(account), bytes, {
    cacheControl: "0",
    contentType,
    upsert: true,
  });
  if (error) throw error;
  return getProfilePhoto(account);
}
