import { api, storageEndpoint } from "../services/supabase";
import { nativeMedia } from "./native";

// Mirror the already-authenticated Supabase session only while the workspace is unlocked.
export function bindMediaSession(account?: string) {
  const engine = nativeMedia;
  if (!engine || !account) return;
  const {
    data: { subscription },
  } = api.auth.onAuthStateChange((_event, session) => {
    if (session?.user.id === account && session.expires_at) {
      engine.setPlaybackSession(
        storageEndpoint,
        account,
        session.access_token,
        session.expires_at,
      );
    } else engine.clearPlaybackSession();
  });
  return () => {
    subscription.unsubscribe();
    engine.clearPlaybackSession();
  };
}
