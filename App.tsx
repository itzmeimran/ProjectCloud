import {useSessionAlerts} from "./src/profile/useSessionAlerts";
import { finishSignup, queueRecovery, recoveryRedirect } from "./src/services/emailCodes";
import {Redeem} from "./src/library/Invite";
import { FeedbackHost } from "./src/FeedbackHost";
import { VideoHost } from "./src/media/FloatingVideo";
import { useGalleryBackup } from "./src/services/galleryBackup";
import { LockKeyholeOpen, LogOut, RotateCcw } from "lucide-react-native";
import { bindMediaSession } from "./src/media/session";
import { nativeMedia } from "./src/media/native";
import { galleryPool } from "./src/media/thumbnailPool";
import { observeVault } from "./src/media/vault";
import React, { useCallback, useEffect, useState } from "react";
import { requestInitialPermissions } from "./src/services/devicePermissions";
import { contactPattern,sharedDetail, sharedResourceFromLink } from "./src/services/sharing";
import { viewPrompt } from "./src/services/shareTools";
import { Alert, AppState, Linking, StatusBar, StyleSheet, View } from "react-native";
import { useFonts } from "expo-font";
import { fontAssets, fonts as typography } from "./src/fonts";
import * as Network from "expo-network";
import { ConnectionBanner } from "./src/ConnectionBanner";
import { AppUpdates, checkForUpdates } from "./src/updates/AppUpdates";
import { WorkspaceHeader } from "./src/WorkspaceHeader";
import { BrandHeader, BrandTitle } from "./src/BrandTitle";
import { useOffline } from "./src/services/connection";
import { watchLibrary } from "./src/services/library";
import { backgroundTransfers } from "./src/services/libraryQueue";
import { useNavigationContainerRef, NavigationContainer, DefaultTheme } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Access } from "./src/access/Access";
import { StartupSplash } from "./src/access/StartupSplash";
import { SplashFinished } from "./src/access/LibraryIllustration";
import { getProfilePhoto, photoUrlLifetime } from "./src/profile/profilePhoto";
import { Workspace } from "./src/library/Workspace";
import { LibraryTabs } from "./src/library/LibraryTabs";
import { MusicBar, MusicSession, openMusic } from "./src/media/MusicBar";
import { IncomingUploads } from "./src/library/RecoverUploads";
import { useReducedMotion } from "./src/library/StorageRain";
import { Preview } from "./src/library/Preview";
import { Billing } from "./src/profile/Billing";
import { Utility } from "./src/profile/Utility";
import { Routes } from "./src/routes";
import {
  auth,
  observeSession,
  observeSentUploads,
  tickMs,
  useWorkspace,
  workspace,
} from "./src/services/workspace";
import { Action, Label, layout, report, sheetRouteOptions, typeSize, useColors } from "./src/ui";
const Stack = createNativeStackNavigator<Routes>();
const introKey = "projectcloud.introductionSeen";
function Shell() {
  useGalleryBackup();
  const offline = useOffline();
  const reduceMotion = useReducedMotion();
  const mediaAccount = useWorkspace(s => s.mediaAccount);
  const cacheAccount = useWorkspace(s => s.cacheAccount);
  const c = useColors(),
    ready = useWorkspace((s) => s.ready),
    error = useWorkspace((s) => s.failure),
    signed = useWorkspace((s) => s.signedIn),
    running = useWorkspace((s) => s.jobs.some((j) => j.status === "Running" || j.status === "Cancelling"));
  const [fonts, fontError] = useFonts(fontAssets);
  useEffect(() => {
    nativeMedia?.clearTemporary().catch(report);
    return observeSession(Network, backgroundTransfers());
  }, []);
  useEffect(() => {
    const warning = AppState.addEventListener("memoryWarning", () => galleryPool.trimIdle());
    return () => warning.remove();
  }, []);
  useEffect(() => {
    if (!ready || !running || !signed || !mediaAccount) return;
    let pending = false;
    const poll = () => {
      if (pending || AppState.currentState !== "active") return;
      pending = true;
      workspace
        .tick()
        .catch(report)
        .finally(() => {
          pending = false;
        });
    };
    poll();
    const timer = setInterval(poll, tickMs);
    const resume=AppState.addEventListener("change",state=>{if(state==="active")poll()});
    return () => {resume.remove();clearInterval(timer)};
  }, [ready, running, signed, mediaAccount]);
  const locked = useWorkspace((s) => s.locked);
  const fontsReady = fonts || !!fontError;
  const challenge = useWorkspace((s) => s.challenge);
  const [introSeen, setIntroSeen] = useState<boolean>();
  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(introKey)
      .then(value => { if (active) setIntroSeen(value !== null); })
      .catch(() => { if (active) setIntroSeen(true); });
    return () => { active = false; };
  }, []);
  const canOpen = ready && fontsReady && introSeen !== undefined;
  const [navReady, setNavReady] = useState(false);
  const [splashFinished, setSplashFinished] = useState(false);
  const finishSplash = useCallback(() => setSplashFinished(true), []);
  const showingSplash = !canOpen || !splashFinished;
  useEffect(() => {
    if (introSeen !== false || (!signed && !challenge && showingSplash)) return;
    // initialParams only affects the next mount, so the current tour stays open.
    setIntroSeen(true);
    void AsyncStorage.setItem(introKey, "1").catch(report);
  }, [introSeen, signed, challenge, showingSplash]);
  const launchSteps = [fontsReady, ready, canOpen && navReady];
  // Clear stale navigation readiness before a locked or offline launch can render.
  if ((!canOpen || locked) && (navReady || splashFinished)) {
    setNavReady(false);
    setSplashFinished(false);
  }
  useEffect(() => {
    if (!showingSplash && !locked) void requestInitialPermissions().catch(report);
  }, [showingSplash, locked]);
  useEffect(() => {
    if (!mediaAccount || locked) return;
    let active = true;
    let pending = false;
    let due = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function refreshPhoto() {
      if (!active || pending || useOffline.getState() || AppState.currentState === "background") return;
      clearTimeout(timer);
      const remaining = due - Date.now();
      if (remaining > 0) {
        timer = setTimeout(refreshPhoto, remaining);
        return;
      }
      pending = true;
      due = Date.now() + (photoUrlLifetime - 60) * 1000;
      const previous = useWorkspace.getState().cloudAvatar;
      try {
        const cloudAvatar = await getProfilePhoto(mediaAccount!);
        const current = useWorkspace.getState();
        if (active && current.mediaAccount === mediaAccount && current.cloudAvatar === previous)
          useWorkspace.setState({ cloudAvatar });
      } catch {
        // Accounts without a cloud photo keep their local photo or initials.
      } finally {
        pending = false;
        if (active) timer = setTimeout(refreshPhoto, Math.max(1000, due - Date.now()));
      }
    }
    void refreshPhoto();
    const resume = AppState.addEventListener("change", state => {
      if (state === "active") void refreshPhoto();
    });
    const reconnect = useOffline.subscribe(offline => { if (!offline) void refreshPhoto(); });
    return () => {
      active = false;
      clearTimeout(timer);
      resume.remove();
      reconnect();
    };
  }, [locked, mediaAccount]);
  useEffect(() => {
    if (ready && signed && !locked && mediaAccount) return observeSentUploads(mediaAccount);
  }, [ready, signed, locked, mediaAccount]);
  useEffect(() => {
    if (!ready || !signed || locked || offline || !mediaAccount) return;
    const library = watchLibrary(mediaAccount);
    const resume = AppState.addEventListener("change", state => {
      if (state === "active") void library.reconcile();
    });
    return () => { resume.remove(); library.stop(); };
  }, [ready, signed, locked, offline, mediaAccount]);
  // Playback ends on lock. The encrypted thumbnail cache belongs to the
  // signed-in account and survives until logout or an account change.
  useEffect(() => {
    if (!cacheAccount) return;
    return () => {
      void nativeMedia?.clearTemporary().catch(report);
      void nativeMedia?.logout(cacheAccount).catch(report);
    };
  }, [cacheAccount]);
  useEffect(() => bindMediaSession(locked ? undefined : mediaAccount), [mediaAccount, locked]);
  useEffect(() => {
    if (ready && signed && mediaAccount && !locked) return observeVault(mediaAccount);
  }, [ready, signed, mediaAccount, locked]);
  useSessionAlerts(signed&&!locked?mediaAccount:undefined);
  const nav = useNavigationContainerRef<Routes>();
  const [ticket,setTicket]=React.useState<string>();
  const [shortcut,setShortcut]=React.useState<string>();
  const [returnToLogin, setReturnToLogin] = useState(false);
  const [resetLink,setResetLink] = useState("");
  const [signupCode, setSignupCode] = useState("");
  const [pendingLink, setPendingLink] = React.useState<string>();
  useEffect(() => {
    let active = true;
    const receive = (url: string) => {
      if (!active || !url.startsWith("cloudspace://")) return;
      if (url === "cloudspace://open/login") { setReturnToLogin(true); return; }
      if (url.startsWith("cloudspace://open/recover")) {
        const match = /^cloudspace:\/\/open\/recover\?code=([a-zA-Z0-9_-]{20,256})$/.exec(url);
        setResetLink(match?.[1] ?? "retry");
        return;
      }
      const signup = /^cloudspace:\/\/open\/signup\?code=([a-zA-Z0-9_-]{20,256})$/.exec(url);
      if (signup) { setSignupCode(signup[1]); return; }
      if (url === "cloudspace://open/updates") return checkForUpdates();
      const shortcut=url.match(/^cloudspace:\/\/open\/(files|transfers|backup|home)$/);
      if(shortcut){setShortcut(shortcut[1]);return}
      const invite=url.slice("cloudspace://invite/".length);
      if(url.startsWith("cloudspace://invite/")&&contactPattern.test(invite)){
        setPendingLink(undefined);setTicket(invite);return;
      }
      setTicket(undefined);
      const id = sharedResourceFromLink(url);
      setPendingLink(id);
      if (!id) report(new Error("Invalid CloudSpace link."));
    };
    const subscription = Linking.addEventListener("url", e => receive(e.url));
    Linking.getInitialURL().then(url => { if (url) receive(url); }).catch(report);
    return () => { active = false; subscription.remove(); };
  }, []);
  useEffect(() => {
    if (offline || !pendingLink || !signed || locked || showingSplash || !mediaAccount || !nav.isReady()) return;
    let active = true;
    sharedDetail(pendingLink).then(({file, once, options}) => {
      if (!active || useWorkspace.getState().mediaAccount !== mediaAccount) return;
      if (once === "used" || (options?.view_limit && options.views >= options.view_limit))
        throw Error("No views left. Open the file in Shared to request another view.");
      if (once || options?.view_limit) {
        Alert.alert(once ? "View once" : "Limited views", viewPrompt(file.name, options), [
          { text: "Cancel", style: "cancel" },
          { text: once ? "Open once" : "Use one view", onPress: () => {
            const current = useWorkspace.getState();
            if (current.locked || current.mediaAccount !== mediaAccount || !current.signedIn) return;
            const confirmed = { ...file, singleViewConfirmed: !!once, shareOptions: options };
            openMusic(confirmed);
            if (file.kind === "audio") return;
            useWorkspace.setState({preview:confirmed,mediaNeighbors:[confirmed]});
            nav.navigate("Preview",{id:file.id,kind:file.kind});
          } },
        ]);
        return;
      }
      if (file.kind === "folder") nav.navigate("Workspace",{tab:"Shared",folder:file.id});
      else {
        openMusic(file);
        if (file.kind === "audio") return;
        useWorkspace.setState({preview:file,mediaNeighbors:[file]});
        nav.navigate("Preview",{id:file.id,kind:file.kind});
      }
    }).catch(e => { if (active) report(e); }).finally(() => { if (active) setPendingLink(undefined); });
    return () => { active = false; };
  }, [pendingLink,signed,locked,showingSplash,mediaAccount,nav,offline]);
  useEffect(()=>{
    if(!shortcut||!navReady||!signed||locked||showingSplash||!mediaAccount||!nav.isReady())return;
    if(shortcut==="backup")nav.navigate("Utility",{page:"Automatic backup"});
    else nav.navigate("Workspace",{tab:shortcut==="files"?"Files":"Home",queue:shortcut==="transfers"});
    setShortcut(undefined);
  },[shortcut,navReady,signed,locked,showingSplash,mediaAccount,nav]);
  useEffect(() => {
    if (!resetLink || !navReady || showingSplash || !nav.isReady()) return;
    setResetLink("");
    if (signed || challenge || locked) return;
    const params: Routes["Access"] = resetLink === "retry" || !recoveryRedirect
      ? {mode:"Forgot password"}
      : {mode:"Reset password",flow:"recover",recoveryId:queueRecovery(resetLink)};
    nav.reset({index:1,routes:[
      {name:"Access",params:{mode:"Sign in"}},
      {name:"Access",params},
    ]});
  }, [resetLink,navReady,showingSplash,signed,challenge,locked,nav]);
  useEffect(() => {
    if (!signupCode || !ready) return;
    setSignupCode("");
    if (signed || challenge || locked) return;
    void finishSignup(signupCode).then(ok => {
      if (ok) return;
      setReturnToLogin(true);
      Alert.alert("Continue with your password", "The link expired or was opened on a different device.");
    });
  }, [signupCode, ready, signed, challenge, locked]);
  useEffect(() => {
    if (!returnToLogin || !navReady || showingSplash || !nav.isReady()) return;
    setReturnToLogin(false);
    if (signed || challenge || locked) return;
    const route = nav.getCurrentRoute();
    const email = route?.name === "Access" ? route.params?.email : undefined;
    nav.reset({ index: 1, routes: [
      { name: "Access", params: { mode: "Welcome" } },
      { name: "Access", params: { mode: "Sign in", email } },
    ] });
  }, [returnToLogin, navReady, showingSplash, signed, challenge, locked, nav]);

  if (locked)
    return (
      <SafeAreaView style={layout.body}>
        <BrandTitle />
        <Label strong>App locked</Label>
        <Action icon={LockKeyholeOpen} title="Unlock" onPress={() => auth.unlock().catch(report)} />
        <Action icon={LogOut} title="Sign out" onPress={() => auth.logout().catch(report)} />
      </SafeAreaView>
    );
  if (offline && !ready)
    return (
      <SafeAreaView style={{ flex: 1, padding: 28, alignItems: "center", justifyContent: "center", gap: 12 }}>
        <BrandTitle />
        <Label muted center>Your workspace will open when you’re back online.</Label>
      </SafeAreaView>
    );
  if (error && !canOpen)
    return (
      <SafeAreaView style={[layout.body, { flex: 1, backgroundColor: c.bg }]}>
        <BrandTitle />
        <Label size={28} strong>
          Your workspace
        </Label>
        <Label>{error}</Label>
        <Action icon={RotateCcw} title="Retry" onPress={() => workspace.load()} />
        <Action icon={LogOut} title="Sign out" onPress={() => auth.logout().catch(report)} />
      </SafeAreaView>
    );
  const navigation = canOpen && (
    <NavigationContainer ref={nav} onReady={() => setNavReady(true)}
      theme={{
        ...DefaultTheme,
        colors: {
          ...DefaultTheme.colors,
          primary: c.accent,
          background: c.bg,
          card: c.card,
          text: c.ink,
          border: c.line,
        },
      }}
    >
      <StatusBar barStyle={(c.bg === "#101724" || c.bg === "#000000") ? "light-content" : "dark-content"} />
      <Stack.Navigator
        layout={({ state, navigation, children }) => {
          const active = state.routes[state.index];
          const workspaceRoute = state.routes.slice(0, state.index + 1).reverse()
            .find(route => route.name === "Workspace");
          const showTabs = active.name === "Workspace" || active.name === "Utility";
          const modal = active.params && "page" in active.params && active.params.page === "Edit profile";
          const params = workspaceRoute?.params;
          return (
            <View style={[styles.app, { backgroundColor: c.bg }]}>
              <View style={styles.app}>
                {children}
                {signed && !modal && (showTabs || active.name === "Billing") && (
                  <WorkspaceHeader routeKey={active.key} />
                )}
                {signed && <VideoHost key={mediaAccount} hidden={!!modal}
                  expand={id => navigation.navigate("Preview", { id, kind: "video" })} />}
              </View>
              {showTabs && (
                <SafeAreaView edges={["left", "right", "bottom"]} pointerEvents={modal ? "none" : "auto"}>
                  <MusicBar />
                  <LibraryTabs
                    tab={params && "tab" in params ? params.tab : "Profile"}
                    onSelect={tab => navigation.reset({
                      index: 0,
                      routes: [{ key: workspaceRoute?.key, name: "Workspace", params: { tab } }],
                    })}
                  />
                </SafeAreaView>
              )}
            </View>
          );
        }}
        screenOptions={{
          headerTintColor: c.ink,
          headerTitleStyle: { fontFamily: typography.heading, fontSize: typeSize(18) },
          contentStyle: { backgroundColor: c.bg },
          animation: reduceMotion ? "none" : "ios_from_right",
        }}
      >
        {signed ? (
          <>
            <Stack.Screen
              name="Workspace"
              component={Workspace}
              initialParams={{ tab: "Home" }}
              options={{ headerShown: false }}
            />
            <Stack.Screen
              name="Utility"
              component={Utility}
              options={({ route }) => ({
                ...(route.params.page === "Edit profile" && sheetRouteOptions),
                headerShown: false,
              })}
            />
            <Stack.Screen
              name="Billing"
              component={Billing}
              options={{ headerShown: false }}
            />
            <Stack.Screen
              name="Preview"
              component={Preview}
              options={({ route }) => ({
                title: "File preview",
                header: ({ navigation, options }) => (
                  <SafeAreaView edges={["top", "left", "right"]} style={{ backgroundColor: c.bg }}>
                    <BrandHeader back={navigation.goBack}
                      trailing={options.headerRight?.({ canGoBack: navigation.canGoBack(), tintColor: c.ink })} />
                    {options.title && options.title !== "File preview" && (
                      <View style={{ paddingHorizontal: 22, paddingBottom: 8 }}>
                        <Label strong lines={1}>{options.title}</Label>
                      </View>
                    )}
                  </SafeAreaView>
                ),
                ...((route.params.kind === "image" || route.params.kind === "video") && {
                  presentation: "transparentModal" as const,
                  contentStyle: { backgroundColor: "transparent" },
                  gestureEnabled: false,
                  animation: "none" as const,
                }),
                headerShown: route.params.kind !== "image" && route.params.kind !== "video",
              })}
            />
          </>
        ) : (
          <Stack.Screen
            name="Access"
            component={Access}
            navigationKey={challenge ? "challenge" : "access"}
            initialParams={{
              mode: challenge ? "Verify" : introSeen ? "Sign in" : "Introduction",
              flow: challenge ? "login" : undefined,
            }}
            options={{ headerShown: false }}
          />
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
  return (
    <View style={styles.app}>
      <View
        style={styles.app}
        pointerEvents={showingSplash ? "none" : "auto"}
        accessibilityElementsHidden={showingSplash}
        importantForAccessibility={showingSplash ? "no-hide-descendants" : "auto"}
      >
        {ticket && signed && !showingSplash && !locked && <Redeem key={ticket} ticket={ticket} close={()=>setTicket(undefined)} accepted={id=>{setTicket(undefined);setPendingLink(id)}}/>}
        <SplashFinished.Provider value={!showingSplash}>{navigation}</SplashFinished.Provider>
        {!showingSplash && signed && !locked && !ticket && <AppUpdates />}
        {!showingSplash && signed && mediaAccount && <IncomingUploads key={mediaAccount} account={mediaAccount} />}
      </View>
      {showingSplash && (
        <View style={StyleSheet.absoluteFill}>
          <StartupSplash
            fontsLoaded={fonts}
            reduceMotion={reduceMotion}
            progress={launchSteps.filter(Boolean).length / launchSteps.length}
            onComplete={finishSplash}
          />
        </View>
      )}
    </View>
  );
}
const styles = StyleSheet.create({ app: { flex: 1 } });
function AppFrame() {
  const colors = useColors();
  const delay=useWorkspace(s=>s.lockMinutes);
  const owner=useWorkspace(s=>s.mediaAccount);
  const last=React.useRef(0);
  useEffect(()=>{
    void nativeMedia?.screenPrivacy?.(true).catch(report);
  },[]);
  useEffect(()=>{
    if(!owner||delay<0)return;
    last.current=Date.now();
    const timer=setInterval(()=>{
      if(AppState.currentState==="active"&&Date.now()-last.current>=Math.max(delay,1)*60000)auth.lockIdle();
    },5000);
    return ()=>clearInterval(timer);
  },[delay,owner]);
  return (
    <View onTouchStart={()=>{last.current=Date.now()}} style={[styles.app, { backgroundColor: colors.bg }]}>
      <ConnectionBanner />
      <Shell />
      <MusicSession />
      <FeedbackHost />
    </View>
  );
}
export default function App() {
  return (
    <SafeAreaProvider>
      <AppFrame />
    </SafeAreaProvider>
  );
}
