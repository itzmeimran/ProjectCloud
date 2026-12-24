import { requireOptionalNativeModule } from "expo";
import type { Thumbnail, Variant } from "./derivatives";
interface NativeMedia {
  copySetupKey?(secret:string):Promise<void>;
  largeCache?():Promise<boolean>;
  resizeCache?(large:boolean):Promise<void>;
  screenPrivacy?(enabled:true):Promise<void>;
  privateVault?(owner:string,action:string,request:string,wifi:boolean):Promise<string>;
  videoQuality?(tag:number,height:number):Promise<number[]>;
  saveFrame?(image:import("expo-video").VideoThumbnail):Promise<void>;
  addListener(
    event: "audioDisconnected",
    callback: () => void,
  ): { remove: () => void };
  issueSource(
    account: string,
    item: string,
    kind: string,
    wifi: boolean,
  ): string;
  releaseSource(uri: string): void;
  fetchThumbnail(account: string, item: string, wifi: boolean): Promise<string>;
  fetchGalleryBatch?(account:string,items:string[],wifi:boolean,edge:number):Promise<Record<string,{uri:string;bytes:number}>>;
  fetchGalleryThumbnail?(account: string, item: string, wifi: boolean, edge: Variant): Promise<{ uri: string; bytes: number }>;
  invalidate(account: string, item: string): Promise<void>;
  logout(account: string): Promise<void>;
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
    wifi: boolean,
  ): Promise<void>;
  completedDownload(
    account: string,
    job: string,
    item: string,
  ): Promise<string>;
  setPlaybackSession(
    endpoint: string,
    account: string,
    token: string,
    expiresAt: number,
  ): void;
  clearPlaybackSession(): void;
  openStream(account: string, item: string, wifiOnly: boolean): Promise<void>;
  openExternal(uri: string, extension: string): Promise<void>;
  openDocument(uri: string): Promise<void>;
  pdfPage(uri: string, index: number): Promise<{ count: number; uri: string }>;
}
export const nativeMedia =
  requireOptionalNativeModule<NativeMedia>("CloudMedia");
