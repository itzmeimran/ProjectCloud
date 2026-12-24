import { VideoHint } from "./PlaybackOptions";
import { useVideoSession } from "./videoState";
import { ReportMetadata } from "./MediaMetadata";
import { speedHold } from "./speedHold";
import { VideoLevels } from "./VideoLevels";
import { VideoTimeline } from "./VideoTimeline";
import { seekTime } from "./videoTime";
import { useReducedMotion } from "../useMotionPreference";
import { MediaOverlay, MediaVisibility, Scrubbing } from "./MediaChrome";
import { MediaSlide, ProtectMediaTouch } from "./MediaPager";
import { ButtonSurface, tapFeedback } from "../ui";
import React, { useEffect, useState, type ReactNode } from "react";
import { findNodeHandle, Animated, AppState, Platform, Pressable, useWindowDimensions, ActivityIndicator, StatusBar, StyleSheet, Text, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useIsFocused } from "@react-navigation/native";
import { useEvent } from "expo";
import { VideoView, type VideoPlayer } from "expo-video";
import { ChevronsRight, PictureInPicture2, Ellipsis, Pause, Play, RotateCcw, RotateCw, X } from "lucide-react-native";

function roundButton(label: string, onPress: () => void, icon: ReactNode, large = false) {
  return (
    <ButtonSurface accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
      style={({ pressed }) => [styles.button, large && styles.large, pressed && { opacity: 0.6 }]}>
      {icon}
    </ButtonSurface>
  );
}

export function MediaHeader({ name, close, more, minimize, options }: { options?: ReactNode; minimize?: () => void; name: string; close: () => void; more?: () => void }) {
  return (
    <View style={styles.header}>
      {roundButton("Close preview", close, <X color="white" size={22} />)}
      <Text numberOfLines={1} ellipsizeMode="middle" style={styles.title}>{name}</Text>
      {options}
      {minimize && roundButton("Picture in picture", minimize, <PictureInPicture2 color="white" size={21} />)}
      {more ? roundButton("More actions", more, <Ellipsis color="white" size={22} />) : !minimize && <View style={{ width: 46 }} />}
    </View>
  );
}

export function VideoMessage({ header, message, retry, loading = false }: {
  header: ReactNode; message: string; retry?: () => void; loading?: boolean;
}) {
  const [visible, setVisible] = React.useContext(MediaVisibility);
  if (loading) return (
    <SafeAreaView style={styles.screen}>
      <StatusBar hidden />
      <MediaSlide>
        <ButtonSurface accessibilityLabel="Toggle video controls" style={StyleSheet.absoluteFill}
          onPress={() => setVisible(value => !value)}>
          <ActivityIndicator size="large" style={StyleSheet.absoluteFill} color="white" accessibilityLabel="Buffering" />
        </ButtonSurface>
      </MediaSlide>
      {visible && header}
    </SafeAreaView>
  );
  return (
    <SafeAreaView style={styles.screen}>
      <StatusBar hidden />
      {header}
      <MediaSlide>
        <View style={styles.center}>
          <Text style={styles.message}>{message}</Text>
          {retry && roundButton("Retry", retry, <RotateCcw color="white" />)}
        </View>
      </MediaSlide>
    </SafeAreaView>
  );
}

function setPosition(player: VideoPlayer, time: number) {
  player.currentTime = time;
}

function PlaybackIcon({ playing }: { playing: boolean }) {
  const reduced = useReducedMotion();
  const [progress] = useState(() => new Animated.Value(playing ? 1 : 0));
  useEffect(() => {
    const transition = Animated.timing(progress, {
      toValue: playing ? 1 : 0, duration: reduced ? 0 : 160, useNativeDriver: Platform.OS !== "web",
    });
    transition.start();
    return () => transition.stop();
  }, [playing, progress, reduced]);
  const scale = progress.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 0.82, 1] });
  return (
    <Animated.View style={{ width: 26, height: 26, transform: [{ scale }] }}>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: Animated.subtract(1, progress), marginLeft: 2 }]}>
        <Play color="white" fill="white" size={26} />
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: progress }]}>
        <Pause color="white" fill="white" size={26} />
      </Animated.View>
    </Animated.View>
  );
}

function SeekFeedback({ direction }: { direction: number }) {
  const reduced = useReducedMotion();
  const [fade] = useState(() => new Animated.Value(1));
  useEffect(() => {
    const animation = Animated.timing(fade, {
      toValue: 0, delay: 320, duration: reduced ? 0 : 230, useNativeDriver: Platform.OS !== "web",
    });
    animation.start();
    return () => animation.stop();
  }, [fade, reduced]);
  const Icon = direction < 0 ? RotateCcw : RotateCw;
  return (
    <Animated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.feedback, direction < 0 ? { left: "12%" } : { right: "12%" }, { opacity: fade }]}>
      <Icon size={18} color="white" />
      <Text style={styles.label}>{direction < 0 ? "-10s" : "+10s"}</Text>
    </Animated.View>
  );
}

function SpeedPill({ active }: { active: boolean }) {
  const { top } = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const [fade] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const animation = Animated.timing(fade, {
      toValue: active ? 1 : 0, duration: reduced ? 0 : active ? 140 : 180,
      useNativeDriver: Platform.OS !== "web",
    });
    animation.start();
    return () => animation.stop();
  }, [active, fade, reduced]);
  return (
    <Animated.View pointerEvents="none" accessibilityElementsHidden={!active}
      importantForAccessibility={active ? "auto" : "no-hide-descendants"}
      style={[styles.speed, { top: top + 84, opacity: fade, transform: [
        { scale: fade.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) },
      ] }]}>
      <ChevronsRight color="#c8ceff" size={18} />
      <Text style={styles.label}>2× Speed</Text>
    </Animated.View>
  );
}

export function VideoControls({ player, header, buffering }: {
  player: VideoPlayer;
  header: ReactNode;
  buffering: boolean;
}) {
  const focused = useIsFocused();
  const { isPlaying } = useEvent(player, "playingChange", { isPlaying: player.playing });
  const surface=React.useRef<React.ElementRef<typeof View>>(null);
  React.useLayoutEffect(()=>{
    const tag=findNodeHandle(surface.current);
    if(tag)useVideoSession.setState({surfaceTag:tag});
    return ()=>{if(useVideoSession.getState().surfaceTag===tag)useVideoSession.setState({surfaceTag:undefined})};
  },[player]);
  const hdrSurface=useVideoSession(s=>s.hdrSurface);
  const systemPip=useVideoSession(s=>s.systemPip);
  const update = useEvent(player, "timeUpdate");
  const [dragging, setDragging] = React.useContext(Scrubbing);
  useEffect(() => () => setDragging(false), [setDragging]);
  const [feedback, setFeedback] = useState({ direction: 0, count: 0 });
  const pending = React.useRef<{ side: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  const { width } = useWindowDimensions();
  useEffect(() => () => clearTimeout(pending.current?.timer), []);
  useEffect(() => {
    if (!focused) {
      clearTimeout(pending.current?.timer);
      pending.current = null;
    }
  }, [focused]);
  const [visible, setVisible] = React.useContext(MediaVisibility);
  const protect = React.useContext(ProtectMediaTouch);
  const hold = React.useMemo(() => speedHold(player), [player]);
  const [boosting, setBoosting] = useState(false);
  const release = React.useCallback(() => {
    if (hold.release()) setBoosting(false);
  }, [hold]);
  React.useLayoutEffect(() => () => { hold.release(); }, [hold]);
  useEffect(() => {
    const playback = player.addListener("playingChange", event => {
      if (!event.isPlaying) release();
    });
    return () => playback.remove();
  }, [player, release]);
  useEffect(() => {
    const listener = AppState.addEventListener("change", state => {
      if (state !== "active") release();
    });
    return () => listener.remove();
  }, [release]);

  const [interaction, setInteraction] = useState(0);
  const duration = Number.isFinite(player.duration) ? player.duration : 0;
  const report = React.useContext(ReportMetadata);
  const track = player.videoTrack ?? player.availableVideoTracks?.[0];
  const frameWidth = track?.size?.width;
  const frameHeight = track?.size?.height;
  const fps = track?.frameRate;
  useEffect(() => {
    report({ width: frameWidth, height: frameHeight, duration, fps });
  }, [report, frameWidth, frameHeight, duration, fps]);
  useEffect(() => {
    if (!focused && !useVideoSession.getState().floating) player.pause();
  }, [focused, player]);
  useEffect(() => {
    if (dragging || !isPlaying || buffering || !visible) return;
    const timer = setTimeout(() => setVisible(false), 3500);
    return () => clearTimeout(timer);
  }, [dragging, isPlaying, buffering, visible, interaction, setVisible]);

  function seek(time: number) {
    if (duration <= 0) return;
    setPosition(player, seekTime(time, duration));
    setInteraction(n => n + 1);
  }

  function tap(x: number) {
    setInteraction(n => n + 1);
    const side = x < width / 2 ? -1 : 1;
    const previous = pending.current;
    clearTimeout(previous?.timer);
    pending.current = null;
    if (previous?.side === side && duration > 0) {
      tapFeedback();
      seek(player.currentTime + side * 10);
      setFeedback(value => ({ direction: side, count: value.count + 1 }));
      return;
    }
    pending.current = { side, timer: setTimeout(() => {
      pending.current = null;
      tapFeedback();
      setVisible(value => !value);
    }, 260) };
  }

  function skip(seconds: number) {
    const Icon = seconds < 0 ? RotateCcw : RotateCw;
    return roundButton(seconds < 0 ? "Back 10 seconds" : "Forward 10 seconds",
      () => seek(player.currentTime + seconds), <>
        <Icon size={28} strokeWidth={1.5} color="white" />
        <Text style={styles.seconds}>10</Text>
      </>);
  }

  return (
    <View style={styles.screen}>
      <MediaSlide>
        <View ref={surface} collapsable={false} style={StyleSheet.absoluteFill}>
        <VideoView player={player} allowsPictureInPicture={!!systemPip} startsPictureInPictureAutomatically={!!systemPip && focused && isPlaying} style={StyleSheet.absoluteFill} nativeControls={false} contentFit="contain" key={hdrSurface?"hdr":"default"} surfaceType={hdrSurface?"surfaceView":"textureView"} />
        </View>
      </MediaSlide>
      <VideoLevels player={player} />
      <Pressable accessibilityRole="button" accessibilityLabel={visible ? "Hide controls" : "Show controls"}
        accessibilityHint="Double tap either side to skip ten seconds. Hold while playing for double speed."
        delayLongPress={420}
        onLongPress={() => {
          if (!focused || buffering || dragging || !hold.start()) return;
          protect();
          clearTimeout(pending.current?.timer);
          pending.current = null;
          setBoosting(true);
          tapFeedback();
        }}
        onPressOut={release}
        onTouchCancel={release}
        style={StyleSheet.absoluteFill} onPress={e => tap(e.nativeEvent.locationX)} />
      <MediaOverlay>
        <SafeAreaView pointerEvents="box-none" style={styles.overlay}>
          {header ?? <View style={{ height: 76 }} />}
          <View pointerEvents="box-none" style={styles.center}>
            {skip(-10)}
            {buffering ? <View pointerEvents="none" style={styles.large} /> :
              roundButton(isPlaying ? "Pause" : "Play", () => {
                if (isPlaying) player.pause();
                else {
                  if (duration && player.currentTime >= duration - 0.1) player.replay();
                  else player.play();
                }
              }, <PlaybackIcon playing={isPlaying} />, true)}
            {skip(10)}
          </View>
          <VideoTimeline player={player} time={player.currentTime} duration={duration} buffered={update?.bufferedPosition ?? 0}
            seek={seek} onDrag={active => {
              clearTimeout(pending.current?.timer);
              pending.current = null;
              if (active) release();
              setDragging(active);
            }} />
        </SafeAreaView>
      </MediaOverlay>
      {!boosting && !buffering && <VideoHint />}
      <SpeedPill active={boosting} />
      {feedback.count > 0 && <SeekFeedback key={feedback.count} direction={feedback.direction} />}
      {buffering && (
        <ActivityIndicator pointerEvents="none" style={StyleSheet.absoluteFill} size="large"
          color="white" accessibilityLabel="Buffering" />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#090B10" },
  overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.18)" },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 18, height: 76, gap: 7 },
  title: { flex: 1, textAlign: "center", color: "white", fontWeight: "700", fontSize: 16, textShadowColor: "#000", textShadowRadius: 5 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 24, paddingHorizontal: 16 },
  message: { color: "white", flexShrink: 1 },
  button: { width: 46, height: 46, borderRadius: 23, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(33,39,51,0.86)" },
  large: { width: 62, height: 62, borderRadius: 31, backgroundColor: "rgba(12,14,20,0.72)", borderWidth: 1, borderColor: "#ffffff36" },
  seconds: { position: "absolute", color: "white", fontSize: 10, fontWeight: "700" },
  speed: { position: "absolute", alignSelf: "center", flexDirection: "row", alignItems: "center", gap: 5,
    borderRadius: 20, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: "rgba(16,18,25,0.86)" },
  feedback: { position: "absolute", top: "34%", flexDirection: "row", gap: 6, alignItems: "center",
    paddingHorizontal: 14, paddingVertical: 10, borderRadius: 24, backgroundColor: "#101219cc" },
  label: { color: "white", fontSize: 13, fontWeight: "600" },
});
