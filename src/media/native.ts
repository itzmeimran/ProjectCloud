import { requireOptionalNativeModule } from "expo";
import type { Thumbnail, Variant } from "./derivatives";
interface NativeMedia {
  thumbnail(
    account: string,
    source: string,
    kind: "pdf" | "image" | "video" | "audio",
    edge: Variant,
  ): Promise<Thumbnail>;
  release(account: string, uri: string): Promise<boolean>;
  clearTemporary(): Promise<boolean>;
  commitThumbnail(
    ticket: string,
    owner: string,
    uri: string,
    width: number,
    height: number,
  ): Promise<void>;
  hasStreaming(): boolean;
  openStream(item: string): Promise<void>;
  openExternal(uri: string): Promise<void>;
  openDocument(uri: string): Promise<void>;
}
export const nativeMedia =
  requireOptionalNativeModule<NativeMedia>("CloudMedia");
