import { ZoomProgress } from "./MediaChrome";
import { useThumbnailZoom } from "./ThumbnailZoom";
import React, { useLayoutEffect, useMemo, useState } from "react";
import { Animated, Easing, PanResponder, Platform, StyleSheet, View } from "react-native";
import { Image as ImageIcon, Play } from "lucide-react-native";
import { useVideoPlayer, VideoView } from "expo-video";
import { picture, playback } from "../library/media";
import type { Entry } from "../library/model";
import { useWorkspace } from "../services/workspace";
import { useReducedMotion } from "../useMotionPreference";
import { GalleryThumbnail } from "./GalleryThumbnail";
import { ImageStage } from "./ImageStage";
import { pageSlots, shouldDismiss, shouldShowDetails, swipeStep, verticalGesture, type VideoLevel } from "./paging";

function VideoPoster({ source }: { source: NonNullable<ReturnType<typeof playback>> }) {
  const player = useVideoPlayer(source, p => { p.muted = true; });
  return <VideoView player={player} nativeControls={false} surfaceType="textureView"
    contentFit="contain" style={StyleSheet.absoluteFill} />;
}

function Neighbor({ file }: { file: Entry }) {
  const account = useWorkspace(s => s.mediaAccount);
  const Icon = file.kind === "video" ? Play : ImageIcon;
  const icon = <Icon size={34} color="#ffffffaa" />;
  if (file.shared === "with") return icon;
  const video = file.kind === "video" && playback(file);
  if (video) return <VideoPoster source={video} />;
  return account && file.owner === account
    ? <GalleryThumbnail file={file} owner={account} square contain edge={512} icon={icon} allowVideoGeneration={false} />
    : icon;
}

type Adjust = (control: VideoLevel, dy: number, height: number) => void;
type LevelHandler = { move: Adjust; end: () => void };
export const RegisterLevels = React.createContext<(handler?: LevelHandler) => void>(() => {});
export const ProtectMediaTouch = React.createContext<() => void>(() => {});
type Page = { slot: number; active: boolean; file: Entry };
const SlideContext = React.createContext<{ offset: Animated.Value; width: number; pages: Page[] } | null>(null);

function SlidePage({ page, children }: React.PropsWithChildren<{ page: Page }>) {
  const { file, active } = page;
  const photo = !active && file.kind === "image" && file.shared !== "with" && picture(file);
  return (
    <View pointerEvents={active ? "auto" : "none"} accessibilityElementsHidden={!active}
      importantForAccessibility={active ? "auto" : "no-hide-descendants"}
      style={styles.page}>
      {active ? children : photo ? (
        <ImageStage key={JSON.stringify([file.id, photo, 0])} source={photo} name={file.name} />
      ) : (
        <View style={styles.side}><Neighbor file={file} /></View>
      )}
    </View>
  );
}

export function MediaSlide({ children }: React.PropsWithChildren) {
  const slide = React.useContext(SlideContext);
  if (!slide) return <>{children}</>;
  const { pages, width, offset } = slide;
  // Only the track moves. A newly mounted neighbor starts offscreen even before
  // the native animation driver has processed the next frame.
  return (
    <Animated.View style={[styles.track, width ? {
      left: pages[0].slot * width, width: pages.length * width,
    } : StyleSheet.absoluteFill, { transform: [{ translateX: offset }] }]}>
      {pages.map(page => (
        <SlidePage key={page.slot + ":" + page.file.id} page={page}>
          {children}
        </SlidePage>
      ))}
    </Animated.View>
  );
}

type Landing = { from: number; to: number; id: string };

export type PagerControls = {
  requestClose: () => void;
  highlight?: number;
  go: (index: number, duration?: number) => void;
  protectTouch: () => void;
};

export function MediaPager({ items, index, select, dismiss, details, children }: {
  items: Entry[];
  index: number;
  dismiss: () => void;
  details: () => void;
  select: (item: Entry) => void;
  children: (controls: PagerControls) => React.ReactNode;
}) {
  const [{ width, height }, measure] = useState({ width: 0, height: 0 });
  const [pull] = useState(() => new Animated.Value(0));
  const [highlight, setHighlight] = useState<number>();
  const [offset] = useState(() => new Animated.Value(0));
  const [landing, setLanding] = useState<Landing>();
  const [target, setTarget] = useState<number>();
  const reduced = useReducedMotion();
  const [pager] = useState(() => createPager(offset, pull, setTarget, setHighlight, setLanding));
  const id = items[index].id;
  const slot = landing ? (id === landing.id ? landing.to : landing.from) : 0;
  const zoom = useThumbnailZoom(id, dismiss);
  useLayoutEffect(() => {
    pager.configure(items, index, slot, width, height, reduced, select, zoom.requestClose, details);
  });
  useLayoutEffect(() => {
    pager.reset();
    return () => { offset.stopAnimation(); pull.stopAnimation(); };
  }, [offset, pull, width, height, pager]);
  useLayoutEffect(() => {
    pager.committed();
  }, [id, pager]);
  const pullStyle = useMemo(() => ({
    transform: [...zoom.contentTransform, { translateY: Animated.multiply(pull, zoom.progress) }],
    opacity: pull.interpolate({ inputRange: [0, Math.max(1, height)], outputRange: [1, 0], extrapolate: "clamp" }),
  }), [pull, height, zoom.contentTransform, zoom.progress]);
  const pages = pageSlots(index, items.length, slot, target)
    .filter(page => width > 0 || page.active)
    .map(page => ({ ...page, file: items[page.index] }));
  return (
    <Animated.View style={[styles.clip, zoom.style]} pointerEvents={zoom.closing ? "none" : "auto"}>
      <Animated.View onLayout={event => measure(event.nativeEvent.layout)} {...pager.handlers}
        style={[styles.root, pullStyle]}>
        <ZoomProgress.Provider value={zoom.progress}>
          <SlideContext.Provider value={{ offset, width, pages }}>
            <ProtectMediaTouch.Provider value={pager.controls.protectTouch}>
              <RegisterLevels.Provider value={pager.registerLevels}>
                {children({ ...pager.controls, highlight, requestClose: zoom.requestClose })}
              </RegisterLevels.Provider>
            </ProtectMediaTouch.Provider>
          </SlideContext.Provider>
        </ZoomProgress.Provider>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  track: { position: "absolute", top: 0, bottom: 0, flexDirection: "row", direction: "ltr" },
  page: { flex: 1, overflow: "hidden" },
  clip: { flex: 1, overflow: "hidden" },
  root: { flex: 1, backgroundColor: "#090a0c", overflow: "hidden" },
  side: { flex: 1, alignItems: "center", justifyContent: "center" },
});

// Keep one responder throughout a drag, even when a thumbnail or playback state changes.
function createPager(offset: Animated.Value, pull: Animated.Value,
  setTarget: (target?: number) => void, setHighlight: (index?: number) => void,
  setLanding: (landing: Landing) => void) {
  let items: Entry[] = [];
  let index = 0, slot = 0, width = 0, height = 0;
  let startX = 0;
  let levels: LevelHandler | undefined;
  let vertical: ReturnType<typeof verticalGesture>;
  let dismiss: () => void;
  let details: () => void;
  function finishPull(close: boolean) {
    settling = true;
    if (close) {
      dismiss();
      return;
    }
    Animated.timing(pull, {
      toValue: 0, duration: reduced ? 0 : 170,
      easing: Easing.out(Easing.cubic), useNativeDriver: Platform.OS !== "web",
    }).start(() => { settling = false; });
  }
  let locked = false, settling = false, reduced = false;
  let select: (file: Entry) => void;
  function settle(step: number, destination?: number, duration = 220) {
    if (settling) return;
    settling = true;
    const nextIndex = destination ?? (index + step + items.length) % items.length;
    const next = items[nextIndex];
    if (step) setLanding({ from: slot, to: slot + step, id: next.id });
    setHighlight(step ? nextIndex : undefined);
    Animated.timing(offset, {
      toValue: -(slot + step) * width, duration: reduced ? 0 : step ? duration : 165,
      easing: Easing.out(Easing.cubic), useNativeDriver: Platform.OS !== "web",
    }).start(({ finished }) => {
      if (finished && step) select(next);
      else {
        settling = false;
        setHighlight(undefined);
        setTarget(undefined);
      }
    });
  }
  const responder = PanResponder.create({
    onStartShouldSetPanResponderCapture: event => {
      locked = event.nativeEvent.touches.length > 1;
      startX = event.nativeEvent.pageX;
      return false;
    },
    onMoveShouldSetPanResponderCapture: (_, g) => {
      if (locked || settling || g.numberActiveTouches !== 1 || !width || !height) return false;
      vertical = verticalGesture(startX, width, items[index].kind === "video", g.dx, g.dy);
      return !!vertical || (items.length > 1 && Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy) * 1.2);
    },
    onPanResponderMove: (_, g) => {
      if (g.numberActiveTouches > 1) locked = true;
      if (locked) return;
      if (vertical === "details") return;
      if (vertical && vertical !== "dismiss") return levels?.move(vertical, g.dy, height);
      if (reduced) return;
      if (vertical) {
        pull.setValue(Math.max(0, Math.min(height, g.dy)));
      } else {
        offset.setValue(-slot * width + Math.max(-width, Math.min(width, g.dx)));
        const step = Math.abs(g.dx) >= 22 ? -Math.sign(g.dx) : 0;
        setHighlight(step ? (index + step + items.length) % items.length : undefined);
      }
    },
    onPanResponderRelease: (_, g) => {
      if (vertical === "details") {
        if (!locked && shouldShowDetails(g.dy, g.vy, height)) details();
        return;
      }
      if (vertical && vertical !== "dismiss") return levels?.end();
      if (vertical) finishPull(!locked && shouldDismiss(g.dy, g.vy, height));
      else settle(locked ? 0 : swipeStep(g.dx, g.vx, width));
    },
    onPanResponderTerminate: () => {
      if (vertical === "details") return;
      if (vertical && vertical !== "dismiss") levels?.end();
      else if (vertical) finishPull(false);
      else settle(0);
    },
  });
  const controls: Omit<PagerControls, "requestClose"> = {
    protectTouch: () => { locked = true; },
    go: (i, duration) => {
      const next = (i + items.length) % items.length;
      if (next === index || settling) return;
      if (Math.abs(i - index) > 1) setTarget(next);
      settle(Math.sign(i - index), next, duration);
    },
  };
  return {
    controls,
    handlers: responder.panHandlers,
    registerLevels(handler?: LevelHandler) { levels = handler; },
    configure(list: Entry[], active: number, position: number, size: number, screenHeight: number, reduce: boolean, change: (file: Entry) => void, close: () => void, showDetails: () => void) {
      items = list;
      index = active;
      slot = position;
      width = size;
      height = screenHeight;
      dismiss = close;
      details = showDetails;
      reduced = reduce;
      select = change;
    },
    reset() {
      offset.setValue(-slot * width);
      pull.setValue(0);
      this.committed();
    },
    committed() {
      setTarget(undefined);
      setHighlight(undefined);
      locked = false;
      settling = false;
    },
  };
}
