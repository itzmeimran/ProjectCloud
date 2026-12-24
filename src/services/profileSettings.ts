import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Appearance } from "./workspace";

export interface ProfileSettings {
  theme: Appearance;
  language: string;
  grid: boolean;
  prefs: Record<string, boolean>;
  galleryFolders: { name: string; uri: string }[];
  concurrency: number;
}

const key = (account: string) => "cloudspace.profile.v1." + account;

// Never persist the rest of the workspace (identity, MFA, files or history) here.
export function saveProfileSettings(account: string, settings: ProfileSettings) {
  const { theme, language, grid, prefs, galleryFolders, concurrency } = settings;
  return AsyncStorage.setItem(key(account), JSON.stringify({
    theme, language, grid, prefs, galleryFolders, concurrency,
  }));
}

export async function readProfileSettings(account: string): Promise<ProfileSettings | undefined> {
  const raw = await AsyncStorage.getItem(key(account));
  if (!raw) return;
  try {
    const value = JSON.parse(raw);
    if (!value || !["System", "Dark", "Light", "OLED"].includes(value.theme) ||
        typeof value.language !== "string" || typeof value.grid !== "boolean" ||
        !Number.isInteger(value.concurrency) || value.concurrency < 1 ||
        !Array.isArray(value.galleryFolders) || !value.galleryFolders.every((f: unknown) =>
          f && typeof f === "object" && "uri" in f && typeof f.uri === "string" &&
          "name" in f && typeof f.name === "string") ||
        !value.prefs || typeof value.prefs !== "object" || Array.isArray(value.prefs) ||
        !Object.values(value.prefs).every(v => typeof v === "boolean")) return;
    const { theme, language, grid, prefs, galleryFolders, concurrency } = value;
    return { theme, language, grid, prefs, galleryFolders, concurrency };
  } catch {
    return;
  }
}
