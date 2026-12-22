import { isPdf, type Entry } from "./model";

type FileInfo = Pick<Entry, "name" | "kind" | "mime">;

const mimeLabels: Record<string, string> = {
  "application/msword": "DOC",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "DOCX",
  "application/vnd.ms-powerpoint": "PPT",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "PPTX",
  "application/vnd.ms-excel": "XLS",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "XLSX",
  "application/zip": "ZIP",
  "text/plain": "TXT",
  "text/csv": "CSV",
  "video/mp4": "MP4",
  "audio/mpeg": "MP3",
  "audio/wav": "WAV",
  "audio/x-wav": "WAV",
  "image/jpeg": "JPG",
  "image/png": "PNG",
};

export function formatBadge(file: FileInfo) {
  if (isPdf(file)) return "PDF";
  const extension = /.+\.([a-z0-9]{1,6})$/i.exec(file.name.trim())?.[1];
  return extension?.toUpperCase() ?? mimeLabels[file.mime?.toLowerCase() ?? ""] ?? "FILE";
}

export function fileType(file: FileInfo) {
  if (file.kind === "image") return "Photo";
  if (file.kind === "video") return "Video";
  if (file.kind === "audio") return "Audio";
  const badge = formatBadge(file);
  if (badge === "PDF") return "PDF";
  if (/^(ZIP|RAR|7Z|TAR|GZ|BZ2|XZ)$/.test(badge)) return "Archive";
  if (/^(PPTX?|PPSX?|ODP|KEY)$/.test(badge)) return "Presentation";
  if (/^(XLSX?|XLSM|CSV|ODS)$/.test(badge)) return "Spreadsheet";
  if (/^(DOCX?|TXT|RTF|ODT|MD)$/.test(badge) || file.kind === "document") return "Document";
  return "Other";
}
