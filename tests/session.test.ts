import { mock, test } from "node:test";
import assert from "node:assert/strict";
import Module, { createRequire } from "node:module";

// Run the application store and SDK against isolated transport and device doubles.
test("restoration, refresh, MFA gate, cache isolation and logout", async () => {
  const secure = new Map<string, string>();
  const plain = new Map<string, string>();
  const storage = (map: Map<string, string>) => ({
    getItem: async (key: string) => map.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: async (key: string) => {
      map.delete(key);
    },
  });
  const native = storage(secure);
  const snapshots = new Map<string, string>();
  let failWrite = false;
  const cache = {
    setUploadPolicy: async () => {},
    setUploadNotifications: async () => {},
    readWorkspace: async (id: string) => snapshots.get(id) ?? null,
    readLegacyWorkspace: async (id: string) => plain.get("cloudspace.workspace." + id)!,
    writeWorkspace: async (id: string, json: string) => {
      if (failWrite) throw Error("Disk full");
      snapshots.set(id, json);
    },
  };
  let credentialAccepted = true;
  let transition: (state: string) => void = () => {};
  const mocks: Record<string, unknown> = {
    "react-native-url-polyfill/auto": {},
    "react-native": {
      Platform: { OS: "android" },
      AppState: {
        currentState: "active",
        addEventListener: (_event: string, callback: typeof transition) => {
          transition = callback;
          return { remove() {} };
        },
      },
    },
    "expo-local-authentication": {
      authenticateAsync: async (options: {
        biometricsSecurityLevel: string;
        disableDeviceFallback: boolean;
      }) => {
        assert.equal(options.biometricsSecurityLevel, "strong");
        assert.equal(options.disableDeviceFallback, false);
        return { success: credentialAccepted };
      },
    },
    "expo-secure-store": {
      getItemAsync: native.getItem,
      setItemAsync: native.setItem,
      deleteItemAsync: native.removeItem,
    },
    "expo-modules-core": { requireOptionalNativeModule: () => cache },
    "@react-native-async-storage/async-storage": {
      ...storage(plain),
      getItem: async (key: string) => {
        const value = plain.get(key) ?? null;
        if (value && value.length > 2 ** 21) throw Error("Row too big to fit into CursorWindow");
        return value;
      },
    },
  };
  const loader = Module as unknown as {
    _load: (name: string, ...args: unknown[]) => unknown;
  };
  const load = loader._load;
  mock.method(
    loader,
    "_load",
    function (this: unknown, name: string, ...args: unknown[]) {
      return mocks[name] ?? load.call(this, name, ...args);
    },
  );
  const loadService = createRequire(__filename);
  const { api, sessionFetch } = loadService(
    "../src/services/supabase",
  ) as typeof import("../src/services/supabase");
  const { auth, workspace, useWorkspace, observeSession } = loadService(
    "../src/services/workspace",
  ) as typeof import("../src/services/workspace");
  const state = useWorkspace.getState;
  const { useOffline } = loadService("../src/services/connection") as typeof import("../src/services/connection");
  let updateNetwork: (state: { isInternetReachable: boolean }) => void = () => {};
  let reachable = true;
  let accountChecks = 0;
  let userChecks = 0;
  let preferenceReads = 0;
  let subject = "alice",
    enrolled = false,
    revoked = false,
    refreshes = 0;
  const user = () => ({
    id: subject,
    email: subject + "@example.test",
    factors: enrolled
      ? [{ id: "factor", factor_type: "totp", status: "verified" }]
      : [],
  });
  const session = () => ({
    user: user(),
    token_type: "bearer",
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    access_token: [
      "e30",
      Buffer.from(JSON.stringify({ sub: subject, aal: "aal1" })).toString(
        "base64url",
      ),
      "YWJj",
    ].join("."),
    refresh_token: "synthetic-refresh",
  });
  mock.method(globalThis, "fetch", async (url: string, options?: RequestInit) => {
    const path = new URL(url).pathname;
    if (path.endsWith("/user") || path.endsWith("/token") || path.endsWith("/cloud_account")) {
      assert.ok(options?.signal);
      if (options.signal.aborted) throw Error("aborted");
    }
    if (path.endsWith("/user")) {
      userChecks++;
      return Response.json(user());
    }
    if (path.endsWith("/token")) {
      refreshes++;
      return Response.json(session());
    }
    if (path.endsWith("/logout")) return new Response(null, { status: 204 });
    if (path.endsWith("/cloud_preferences")) {
      preferenceReads++;
      return Response.json({file_mode:"Detailed list",photo_mode:null});
    }
    if (path.endsWith("/cloud_account")) {
      accountChecks++;
      return Response.json(
        revoked
          ? []
          : [
              {
                display_name: subject,
                quota_bytes: 1e11,
                committed_bytes: 0,
                available_bytes: 1e11,
              },
            ],
      );
    }
    throw Error("Unexpected test endpoint");
  });
  try {
    const cancelled = new AbortController();
    cancelled.abort();
    await assert.rejects(sessionFetch("https://example.test/auth/v1/user", {signal: cancelled.signal}), /aborted/);
    await api.auth.getSession();
    secure.set(
      "cloudspace.session",
      JSON.stringify({ ...session(), expires_at: 1 }),
    );
    const key = "cloudspace.workspace.alice";
    const large = JSON.stringify({jobs: [{ id: "pending", status: "Paused", file: {name: "x".repeat(2 ** 21)} }]});
    plain.set(key, large);
    plain.set("cloudspace.workspace.other", "untouched");
    failWrite = true;
    await workspace.load();
    assert.match(state().failure, /saved workspace/);
    assert.equal(plain.get(key), large);
    failWrite = false;
    await workspace.load();
    assert.equal(state().jobs[0].id, "pending");
    assert.equal(snapshots.get("alice"), large);
    assert.equal(plain.has(key), false);
    assert.equal(plain.get("cloudspace.workspace.other"), "untouched");
    assert.equal(refreshes, 1);
    assert.equal(state().signedIn, true);
    const usersBefore = userChecks;
    const checksBefore = accountChecks;
    await Promise.all(Array.from({ length: 20 }, () => workspace.load()));
    assert.equal(userChecks, usersBefore + 1);
    assert.equal(accountChecks, checksBefore + 1);
    assert.equal(preferenceReads, 1);
    assert.equal(state().fileMode, "Detailed list");
    await workspace.savePosition("alice", "fixture", 23);
    await workspace.savePosition("bob", "wrong", 12);
    assert.deepEqual(state().positions, {fixture: 23});
    await workspace.saveSearch("Family");
    await workspace.saveSearch("  family  ");
    assert.deepEqual(state().searches, ["family"]);
    await workspace.clearSearches();
    assert.deepEqual(state().searches, []);
    await workspace.saveSearch("Trip");
    await workspace.preferences({ language: "English (India)" });
    assert.ok(!JSON.stringify([...snapshots]).includes("synthetic-refresh"));
    assert.ok(!snapshots.get("alice")?.includes("alice@example.test"));
    await auth.configureLock(0);
    let requestToken!: (event: { account: string }) => void;
    let renewed = 0;
    let cleared = 0;
    let removed = false;
    const stop = observeSession({
      getNetworkStateAsync: async () => ({ isInternetReachable: reachable }),
      addNetworkStateListener: listener => {
        updateNetwork = listener;
        return { remove() {} };
      },
    }, {
      addListener(_, listener) {
        requestToken = listener;
        return { remove() { removed = true; } };
      },
      renewTransferSession(account, token, expires) {
        assert.equal(account, "alice");
        assert.equal(token, session().access_token);
        assert.ok(expires > Date.now() / 1000);
        renewed++;
      },
      clearTransferSession() { cleared++; },
    });
    try {
      await new Promise((resolve) => setTimeout(resolve, 30));
      reachable = false;
      updateNetwork({ isInternetReachable: false });
      const checks = accountChecks;
      await workspace.load();
      assert.equal(useOffline.getState(), true);
      assert.equal(accountChecks, checks);
      assert.equal(state().signedIn, true);
      assert.equal(state().failure, "");
      const beforeLock = cleared;
      const beforeSearches = state().searches;
      const beforeJobs = state().jobs;
      const beforeSnapshot = snapshots.get("alice");
      transition("background");
      assert.equal(state().signedIn, false);
      assert.equal(state().cacheAccount, "alice");
      assert.deepEqual(state().searches, []);
      assert.equal(snapshots.get("alice"), beforeSnapshot);
      assert.equal(cleared, beforeLock);
      transition("active");
      await workspace.load();
      assert.equal(state().ready, false);
      assert.equal(state().mediaAccount, undefined);
      reachable = true;
      updateNetwork({ isInternetReachable: true });
      await new Promise((resolve) => setTimeout(resolve, 40));
      assert.equal(useOffline.getState(), false);
      assert.ok(accountChecks > checks);
      assert.equal(state().locked, true);
      assert.equal(cleared, beforeLock);
      requestToken({account:"bob"});
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(renewed, 0);
      requestToken({account:"alice"});
      await new Promise(resolve => setTimeout(resolve, 35));
      assert.equal(renewed, 1);
      assert.equal(state().signedIn, false);
      assert.equal(state().locked, true);
      assert.equal(state().mediaAccount, undefined);
      credentialAccepted = false;
      await assert.rejects(auth.unlock(), /verification was cancelled/);
      assert.equal(state().signedIn, false);
      assert.equal(state().cacheAccount, "alice");
      assert.equal(snapshots.get("alice"), beforeSnapshot);
      credentialAccepted = true;
      const beforeUnlock = userChecks;
      await auth.unlock();
      assert.equal(userChecks, beforeUnlock + 1, "device unlock validates the live user once");
      assert.equal(state().signedIn, true);
      assert.equal(state().searches, beforeSearches);
      assert.equal(state().jobs, beforeJobs);
      assert.deepEqual(state().positions, { fixture: 23 });
      assert.equal(state().language, "English (India)");
      await auth.configureLock(-1);
      const afterUnlock = accountChecks;
      transition("background");
      transition("active");
      await new Promise(resolve => setTimeout(resolve, 35));
      assert.equal(accountChecks, afterUnlock, "short resume reuses the verified account");
      const now = Date.now();
      const clock = mock.method(Date, "now", () => now + 61000);
      try {
        transition("background");
        transition("active");
        await new Promise(resolve => setTimeout(resolve, 40));
        assert.equal(accountChecks, afterUnlock + 1, "stale account is revalidated on resume");
      } finally {
        clock.mock.restore();
      }
    } finally {
      stop();
      assert.ok(removed);
      assert.ok(cleared > 0);
    }
    // A pre-upgrade snapshot may include server-derived fields and completed jobs.
    snapshots.set(
      "alice",
      JSON.stringify({
        ...JSON.parse(snapshots.get("alice")!),
        email: "alice@example.test",
        name: "Private name",
        notices: [{ text: "private alert" }],
        jobs: [{ status: "Complete", file: { name: "private history" } }],
      }),
    );
    const before = state().prefs;
    const choices = Promise.all([
      workspace.preferences({ theme: "Dark", galleryFolders: [{ name: "Camera", uri: "content://camera" }],
        prefs: { ...before, "Automatic backup": true, "Include videos": false, "Wi-Fi only": true, Multipath: false } }),
      workspace.preferences({ prefs: { ...before, "Upload notifications": false, "Animated background": false } }),
    ]);
    await Promise.all([choices, auth.logout()]);
    assert.equal(state().cacheAccount, undefined);
    const saved = JSON.parse(snapshots.get("alice")!);
    assert.equal(saved.email, undefined);
    assert.equal(saved.name, undefined);
    assert.deepEqual(saved.notices, []);
    assert.deepEqual(saved.jobs, []);
    assert.deepEqual(saved.positions, {});
    assert.deepEqual(saved.searches, []);
    assert.equal(saved.language, "English (India)");
    assert.equal(secure.has("cloudspace.session"), false);
    assert.equal(state().email, "");
    const profile = JSON.parse(plain.get("cloudspace.profile.v1.alice")!);
    assert.deepEqual(Object.keys(profile).sort(), ["concurrency", "galleryFolders", "grid", "language", "prefs", "theme"]);
    assert.equal(profile.prefs["Upload notifications"], false);
    assert.equal(profile.prefs["Automatic backup"], true);
    snapshots.delete("alice");
    subject = "bob";
    enrolled = true;
    secure.set("cloudspace.session", JSON.stringify(session()));
    await workspace.load();
    assert.equal(state().signedIn, false);
    assert.equal(state().challenge, "factor");
    enrolled = false;
    secure.set("cloudspace.session", JSON.stringify(session()));
    await workspace.load();
    assert.equal(state().name, "bob");
    assert.deepEqual(state().searches, []);
    assert.equal(state().language, "English");
    assert.equal(state().theme, "System");
    assert.equal(state().prefs["Upload notifications"], true);
    assert.equal(state().prefs["Automatic backup"], undefined);
    assert.deepEqual(state().galleryFolders, []);
    await workspace.preferences({ language: "English (UK)" });
    await auth.logout();
    subject = "alice";
    secure.set("cloudspace.session", JSON.stringify(session()));
    await workspace.load();
    assert.equal(state().signedIn, true);
    assert.equal(state().theme, "Dark");
    assert.equal(state().language, "English (India)");
    assert.deepEqual(state().galleryFolders, [{ name: "Camera", uri: "content://camera" }]);
    assert.deepEqual(state().prefs, { ...before, "Upload notifications": false, "Animated background": false,
      "Automatic backup": true, "Include videos": false, "Wi-Fi only": true, Multipath: false });
    await auth.logout();
    subject = "bob";
    secure.set("cloudspace.session", JSON.stringify(session()));
    await workspace.load();
    assert.equal(state().language, "English (UK)");
    await workspace.saveSearch("Bob private search");
    snapshots.set(
      "bob",
      JSON.stringify({
        ...JSON.parse(snapshots.get("bob")!),
        notices: [{ text: "private alert" }],
      }),
    );
    revoked = true;
    await workspace.load();
    assert.equal(state().signedIn, false);
    assert.equal(secure.has("cloudspace.session"), false);
    assert.deepEqual(JSON.parse(snapshots.get("bob")!).notices, []);
  } finally {
    await api.auth.stopAutoRefresh();
    mock.restoreAll();
  }
});
