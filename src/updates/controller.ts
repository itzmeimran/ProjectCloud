import { createStore } from "zustand/vanilla";

interface Release {
  version: string;
  code: number;
  bytes: number;
  notes: string;
  compatible: boolean;
  dismissed: boolean;
  ready: boolean;
}

export interface AndroidUpdates {
  version: string;
  check(): Promise<Release | null>;
  seen(code: number): void;
  dismiss(code: number): void;
  download(code: number, id: number, url: string): Promise<void>;
  cancel(id: number): void;
  canInstall(): boolean;
  openSettings(): Promise<void>;
  install(code: number): Promise<void>;
  addListener(event: "progress", handler: (data: { id: number; percent: number }) => void): { remove(): void };
}

type Screen =
  | { phase: "hidden" | "checking" | "current" | "incompatible" | "failed" }
  | { phase: "available" | "permission" | "ready" | "installing" | "retry"; release: Release; error?: string }
  | { phase: "downloading"; release: Release; percent: number };

export function updateController(native: AndroidUpdates, authorize: (code: number) => Promise<string>) {
  const state = createStore<Screen>(() => ({ phase: "hidden" }));
  const show = (screen: Screen) => state.setState(screen, true);
  let operation = 0;
  let lastCheck = 0;
  let pending = false;
  const ready = (release: Release, error?: string) =>
    show({ phase: native.canInstall() ? "ready" : "permission", release, error });

  async function check(manual = false) {
    if (pending) {
      if (manual) show({ phase: "checking" });
      return;
    }
    if (state.getState().phase !== "hidden" && state.getState().phase !== "failed") return;
    if (!manual && Date.now() - lastCheck < 30 * 60_000) return;
    pending = true;
    const id = ++operation;
    if (manual) show({ phase: "checking" });
    try {
      const release = await native.check();
      if (operation !== id) return;
      lastCheck = Date.now();
      const requested = state.getState().phase === "checking";
      if (!release || !release.compatible) {
        if (requested) show({ phase: release ? "incompatible" : "current" });
      } else if (requested || !release.dismissed) {
        native.seen(release.code);
        if (release.ready) ready(release);
        else show({ phase: "available", release });
      }
    } catch {
      if (id === operation && state.getState().phase === "checking") show({ phase: "failed" });
    } finally {
      if (id === operation) pending = false;
    }
  }

  function close() {
    const current = state.getState();
    if (current.phase === "installing") return;
    if (current.phase === "downloading") native.cancel(operation);
    if ("release" in current) native.dismiss(current.release.code);
    ++operation;
    pending = false;
    show({ phase: "hidden" });
  }

  async function download() {
    const current = state.getState();
    if (current.phase !== "available") return;
    const { release } = current;
    const id = ++operation;
    show({ phase: "downloading", release, percent: 0 });
    const progress = native.addListener("progress", event => {
      if (event.id === id && operation === id)
        show({ phase: "downloading", release, percent: event.percent });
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

  return { state, check, download, install, close, resume, retry };
}
