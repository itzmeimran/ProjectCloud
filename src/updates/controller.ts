import { createStore } from "zustand/vanilla";

interface Release {
  version: string;
  code: number;
  bytes: number;
  notes: string;
  compatible: boolean;
  dismissed: boolean;
  ready: boolean;
  partial?: boolean;
  patchBytes?: number;
  channel?: string;
}

export interface AndroidUpdates {
  version: string;
  installedCode?: number;
  preferences?(): {wifi:boolean;beta:boolean};
  configure?(wifi:boolean,beta:boolean): void;
  installedUpdate?(): string | null;
  remind?(code:number): void;
  check(): Promise<Release | null>;
  alert?(code: number): void;
  seen(code: number): void;
  dismiss(code: number): void;
  download(code: number, id: number, url: string): Promise<void>;
  cancel(id: number): void;
  canInstall(): boolean;
  openSettings(): Promise<void>;
  install(code: number): Promise<void>;
  addListener(event: "progress", handler: (data: { id: number; percent: number; waiting?:boolean }) => void): { remove(): void };
}

type Screen =
  | { phase: "hidden" | "checking" | "current" | "incompatible" | "failed" }
  | { phase: "available" | "permission" | "ready" | "installing" | "retry"; release: Release; error?: string }
  | { phase: "updated"; notes:string }
  | { phase: "downloading"; release: Release; percent: number; waiting?:boolean; minimized?:boolean };

export function updateController(native: AndroidUpdates, authorize: (code: number) => Promise<string>) {
  const state = createStore<Screen>(() => ({ phase: "hidden" }));
  const show = (screen: Screen) => state.setState(screen, true);
  let operation = 0;
  let lastCheck = 0;
  let pending = false;
  let dirty = false;

  function releaseChanged() {
    dirty = true;
    if (!pending && state.getState().phase === "hidden") void check();
  }

  function hide() {
    show({ phase: "hidden" });
    if (dirty) releaseChanged();
  }
  const ready = (release: Release, error?: string) =>
    show({ phase: native.canInstall() ? "ready" : "permission", release, error });

  let first = true;
  async function check(manual = false) {
    if (first) {
      first = false;
      const notes = native.installedUpdate?.();
      if (notes != null) return show({phase:"updated",notes});
    }
    const active = state.getState();
    if (manual && active.phase === "downloading") return show({...active,minimized:false});
    if (pending) {
      if (manual) show({ phase: "checking" });
      return;
    }
    if (state.getState().phase !== "hidden" && state.getState().phase !== "failed") return;
    if (!manual && !dirty && Date.now() - lastCheck < 30 * 60_000) return;
    pending = true;
    const id = ++operation;
    if (manual) show({ phase: "checking" });
    try {
      let release: Release | null;
      do {
        dirty = false;
        release = await native.check();
        if (operation !== id) return;
      } while (dirty);
      lastCheck = Date.now();
      const requested = state.getState().phase === "checking";
      if (!release || !release.compatible) {
        if (requested) show({ phase: release ? "incompatible" : "current" });
      } else if (requested || !release.dismissed) {
        if (requested || release.ready) native.seen(release.code);
        else native.alert?.(release.code);
        if (release.ready) ready(release);
        else show({ phase: "available", release });
      }
    } catch {
      if (id === operation && state.getState().phase === "checking") show({ phase: "failed" });
    } finally {
      if (id === operation) {
        pending = false;
        if (dirty) releaseChanged();
      }
    }
  }

  function close() {
    const current = state.getState();
    if (current.phase === "installing") return;
    if (current.phase === "downloading") native.cancel(operation);
    else if ("release" in current) native.dismiss(current.release.code);
    ++operation;
    pending = false;
    hide();
  }

  async function download() {
    const current = state.getState();
    if (current.phase !== "available") return;
    const { release } = current;
    native.seen(release.code);
    const id = ++operation;
    show({ phase: "downloading", release, percent: 0 });
    const progress = native.addListener("progress", event => {
      if (event.id === id && operation === id)
        show({ phase: "downloading", release, percent: event.percent, waiting:event.waiting,
          minimized:(state.getState() as {minimized?:boolean}).minimized });
    });
    try {
      const url = await authorize(release.code);
      if (operation !== id) return;
      await native.download(release.code, id, url);
      if (operation === id) ready(release);
    } catch {
      if (operation === id) show({ phase: "retry", release });
    } finally {
      progress.remove();
    }
  }

  async function install() {
    const current = state.getState();
    if (current.phase !== "ready" && current.phase !== "permission") return;
    const { release } = current;
    const id = ++operation;
    try {
      if (!native.canInstall()) {
        await native.openSettings();
        if (id === operation) ready(release);
        return;
      }
      show({ phase: "installing", release });
      await native.install(release.code);
      // Handing off to Android isn't proof of installation. Keep the retry action on cancel.
      ready(release);
    } catch {
      if (id !== operation) return;
      if (!native.canInstall()) ready(release, "Open Android settings and allow installs from Project Cloud.");
      else show({ phase: "retry", release });
    }
  }

  function resume() {
    const current = state.getState();
    if (current.phase === "permission" || current.phase === "ready") ready(current.release);
    else if (current.phase === "hidden") void check();
  }

  function retry() {
    show({ phase: "hidden" });
    void check(true);
  }

  function later() {
    const current=state.getState();
    if (!("release" in current) || current.phase==="downloading" || current.phase==="installing") return;
    native.remind?.(current.release.code);
    hide();
  }
  function minimize() {
    const current=state.getState();
    if(current.phase==="downloading") show({...current,minimized:true});
  }
  return { state, releaseChanged, check, download, install, close, resume, retry, later, minimize };
}
