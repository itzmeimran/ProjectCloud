import { File } from "expo-file-system";

export function readPhoto(uri: string) {
  return new File(uri).arrayBuffer();
}
