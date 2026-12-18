import { nativeMedia } from "./native";

// Keep the URI stable so Android can reuse a recently decoded photo.
const idle = new Map<string, {
  account: string;
  file: string;
  uri: string;
  timer: ReturnType<typeof setTimeout>;
}>();

function remove(key: string, release: boolean) {
  const entry = idle.get(key);
  if (!entry) return;
  clearTimeout(entry.timer);
  idle.delete(key);
  if (release) nativeMedia?.releaseSource(entry.uri);
  return entry.uri;
}

export function takePhotoSource(key: string) {
  return remove(key, false);
}

export function rememberPhotoSource(key: string, account: string, file: string, uri: string) {
  remove(key, true);
  idle.set(key, { account, file, uri, timer: setTimeout(() => remove(key, true), 60000) });
  if (idle.size > 8) remove(idle.keys().next().value!, true);
}

export function clearPhotoSources(account: string, files?: string[]) {
  for (const [key, entry] of idle) {
    if (entry.account === account && (!files || files.includes(entry.file))) remove(key, true);
  }
}
