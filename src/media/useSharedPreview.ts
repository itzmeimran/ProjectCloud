import { useEffect, useState } from "react";
import type { Entry } from "../library/model";
import { sharedDetail } from "../services/sharing";
import { useWorkspace } from "../services/workspace";

// A recipient preview starts with fresh authorization. Unmount its media source
// when the lease ends, including while a recheck is offline or pending.
export function useSharedPreview(file?: Entry, attempt = 0) {
  const account = useWorkspace(state => state.mediaAccount);
  const id = file?.shared === "with" ? file.id : undefined;
  const key = JSON.stringify([account, id, attempt]);
  const [permission, setPermission] = useState<{ key: string; allowed: boolean; revision?: string; options?: Entry["shareOptions"] }>();
  useEffect(() => {
    if (!account || !id) return;
    let active = true;
    let started = false;
    let timer: ReturnType<typeof setTimeout>;
    let deadline: ReturnType<typeof setTimeout>;
    async function check() {
      try {
        const detail = await sharedDetail(id!);
        if (!started && detail.options?.view_limit && (detail.options.views >= detail.options.view_limit ||
          file?.shareOptions?.view_limit !== detail.options.view_limit))
          throw Error("Confirm a remaining view from Shared.");
        if (!started && detail.once && (!file?.singleViewConfirmed || detail.once === "used")) {
          throw Error("Open a view-once file directly from Shared.");
        }
        started = true;
        if (active) {
          setPermission({ key, allowed: true, revision: detail.passwordRevision, options: detail.options });
          const remaining = detail.expiresAt
            ? Date.parse(detail.expiresAt) - Date.now()
            : 30000;
          const lease = Math.max(1, Math.min(30000, remaining));
          clearTimeout(deadline);
          deadline = setTimeout(() => {
            if (active) setPermission({ key, allowed: false });
          }, lease);
          timer = setTimeout(check, Math.max(1000, lease - 5000));
        }
      } catch {
        if (active) setPermission({ key, allowed: false });
      }
    }
    void check();
    return () => {
      active = false;
      clearTimeout(timer);
      clearTimeout(deadline);
    };
  }, [account, id, key, file?.singleViewConfirmed, file?.shareOptions?.view_limit]);
  const current = permission?.key === key ? permission : undefined;
  return {
    file: !id ? file : current?.allowed && file
      ? { ...file, uri: undefined, passwordRevision: current.revision, shareOptions: current.options } : undefined,
    pending: !!id && !!account && !current,
  };
}
