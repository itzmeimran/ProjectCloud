import type { VideoPlayer } from "expo-video";
import { create } from "zustand";
import type { Entry } from "../library/model";

export type VideoRequest = { file: Entry; account?: string; attempt: number };
type Session = {
  watermark?: string;
  timedOut?: boolean;
  expiresAt?: number;
  request?: VideoRequest;
  floating: boolean;
  hdrSurface?:boolean;surfaceTag?:number;systemPip?:boolean;
  neighbors?: Entry[];
  player?: VideoPlayer;
  failed?: boolean;
};
export const empty: Session = { floating: false };
export const useVideoSession = create<Session>(() => empty);

export function closeVideo() {
  useVideoSession.getState().player?.pause();
  useVideoSession.setState(empty, true);
}

export function retryVideo() {
  const { request } = useVideoSession.getState();
  if (request) useVideoSession.setState({
    request: { ...request, attempt: request.attempt + 1 }, failed: false, player: undefined,
  });
}

export function minimizeVideo(file: Entry, neighbors: Entry[], back: () => void) {
  const session = useVideoSession.getState();
  if (session.request?.file.id !== file.id || !session.player || session.floating) return;
  useVideoSession.setState({ floating: true, neighbors, request: { ...session.request, file } });
  back();
}

export function matchesVideo(current: VideoRequest | undefined, file: Entry | undefined, account?: string) {
  return !!current && !!file && current.account === account && current.file.id === file.id &&
    current.file.modified === file.modified && current.file.uri === file.uri && current.file.shared === file.shared;
}

export function attachVideo(entry: Entry, account?: string) {
  const state = useVideoSession.getState();
  if (matchesVideo(state.request, entry, account)) {
    useVideoSession.setState({ floating: false });
  } else {
    state.player?.pause();
    useVideoSession.setState({ request: { file: entry, account, attempt: 0 }, floating: false }, true);
  }
}

export function detachVideo(id: string) {
  const state = useVideoSession.getState();
  if (!state.floating && state.request?.file.id === id) closeVideo();
}
