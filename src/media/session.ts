import { recoverTransfers, useWorkspace } from "../services/workspace";
import { clearPhotoSources } from "./recentPhotoSources";
import { galleryPool } from "./thumbnailPool";
import { create } from "zustand";
import { api, storageEndpoint } from "../services/supabase";
import { nativeMedia } from "./native";
import { bindThumbnailStore, clearThumbnailStore } from "./importThumbnail";

export const useMediaAccount = create<string | undefined>(() => undefined);

export function bindMediaSession(account?: string) {
  const engine = nativeMedia;
  if (!engine || !account) return;
  const clear = () => {
    useMediaAccount.setState(undefined, true);
    clearPhotoSources(account);
    galleryPool.clear();
    clearThumbnailStore();
    engine.clearPlaybackSession();
    void engine.logout(account).catch(() => {});
  };
  const {
    data: { subscription },
  } = api.auth.onAuthStateChange((_event, session) => {
    if (session?.user.id !== account || !session.expires_at) {
      clear();
      return;
    }
    engine.setPlaybackSession(
      storageEndpoint,
      account,
      session.access_token,
      session.expires_at,
    );
    if (useMediaAccount.getState() === account) {
      if (_event === "TOKEN_REFRESHED") void recoverTransfers(account).catch(() => {});
      return;
    }
    useMediaAccount.setState(account, true);
    void recoverTransfers(account).catch(() => {});
    bindThumbnailStore(account, {
      // The native service makes the durable reservation after measuring the rendered PNG.
      async reserve(source) {
        return { ticket: source.version };
      },
      async encryptAndCommit(ticket, image, signal) {
        if (signal.aborted) throw Error("Cancelled");
        await engine.commitThumbnail(
          ticket,
          account,
          image.uri,
          image.width,
          image.height,
          !!useWorkspace.getState().prefs["Wi-Fi only"],
        );
      },
      // A retry may follow an ambiguous B2 completion. The worker reconciles expired tickets.
      async abandon() {},
    });
  });
  return () => {
    subscription.unsubscribe();
    clear();
  };
}
