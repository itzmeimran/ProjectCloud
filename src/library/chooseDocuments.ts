import * as Picker from "expo-document-picker";
import { kindFromName, makeEntry, type Kind } from "./model";
export async function chooseDocuments() {
  const result = await Picker.getDocumentAsync({
    multiple: true,
    copyToCacheDirectory: false,
  });
  if (result.canceled) return;
  const incoming = result.assets.map((a) => {
    const mime = a.mimeType ?? "";
    const kind: Kind = mime.startsWith("image/")
      ? "image"
      : mime.startsWith("video/")
        ? "video"
        : mime.startsWith("audio/")
          ? "audio"
          : mime.startsWith("text/") || /pdf|document/.test(mime)
            ? "document"
            : kindFromName(a.name);
    return { ...makeEntry(a.name, kind, null, a.size ?? 0), uri: a.uri };
  });
  return incoming;
}
