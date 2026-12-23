import { recoverTransfers, useWorkspace } from "../services/workspace";
import { clearPhotoSources } from "./recentPhotoSources";
import { create } from "zustand";
import { api, storageEndpoint } from "../services/supabase";
import { nativeMedia } from "./native";
import { bindThumbnailStore, clearThumbnailStore } from "./importThumbnail";

export const useMediaAccount = create<string | undefined>(() => undefined);
export const useRecoveredAccount = create<string | undefined>(() => undefined);

export function bindMediaSession(account?: string) {
  const engine = nativeMedia;
  if (!engine || !account) return;
  const clear = () => {
    useMediaAccount.setState(undefined, true);
    useRecoveredAccount.setState(undefined, true);
    clearPhotoSources(account);
    clearThumbnailStore();
    engine.clearPlaybackSession();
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
    const recover = () => recoverTransfers(account).then(() => {
      if (useMediaAccount.getState() === account) useRecoveredAccount.setState(account, true);
    }).catch(() => {});
    if (useMediaAccount.getState() === account) {
      if (_event === "TOKEN_REFRESHED") void recover();
      return;
    }
    useMediaAccount.setState(account, true);
    void recover();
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
