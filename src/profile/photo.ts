import { File, Paths } from "expo-file-system";
import { newId } from "../library/model";

export async function preparePhoto(uri: string) {
  const source = new File(uri);
  const file = new File(Paths.document, "profile-" + newId() + source.extension);
  source.copy(file);
  return file.uri;
}

export function discardPhoto(uri?: string) {
  if (uri?.startsWith(Paths.document.uri + "profile-")) {
    const file = new File(uri);
    if (file.exists) file.delete();
  }
}
