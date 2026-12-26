import {useSleep} from "./SleepTimer";
import { FilePassword } from "../library/FilePassword";
import { openMusic } from "./MusicBar";
import React, { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { ActivityIndicator, Animated, Easing, PanResponder, Platform, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { VideoView, type VideoPlayer } from "expo-video";
import { useEvent } from "expo";
import { Maximize2, Pause, Play, RotateCcw, X } from "lucide-react-native";
import { playback } from "../library/media";
import { useWorkspace } from "../services/workspace";
import { ButtonSurface } from "../ui";
import { useReducedMotion } from "../useMotionPreference";
import { Playback } from "./LocalPlayer";
import { useLocalOriginal } from "./useLocalOriginal";
import { supportsCloudPreview, useRemoteOriginal } from "./useRemoteOriginal";
import { useSharedPreview } from "./useSharedPreview";
import { VideoControls } from "./VideoControls";
import { floatingBounds, floatingPosition, type Bounds } from "./floatingBounds";
import { closeVideo, retryVideo, useVideoSession, type VideoRequest } from "./videoState";

export function FullVideo({ player }: { player: VideoPlayer }) {
  const { status } = useEvent(player, "statusChange", { status: player.status });
  return <VideoControls player={player} header={null} buffering={status === "loading" || status === "idle"} />;
}

// A single owner keeps both the decoder and the cloud access lease alive during navigation.
function Publish({ player, error }: { player?: VideoPlayer; error: boolean }) {
  useSleep(player);
  useLayoutEffect(() => {
    useVideoSession.setState({ player, failed: error });
    return () => {
      if (useVideoSession.getState().player === player) useVideoSession.setState({ player: undefined });
    };
  }, [player, error]);
  return null;
}

function ResolveVideo({ request }: { request: VideoRequest }) {
  const { file, attempt } = request;
  useEffect(() => { openMusic(file); }, [file]);
  const shared = useSharedPreview(file, attempt);
  const local = useLocalOriginal(shared.file);
  const remote = useRemoteOriginal(local, attempt);
  const watermark = remote.file?.shareOptions?.watermark ? request.account : undefined;
  useLayoutEffect(()=>{
    useVideoSession.setState({watermark,timedOut:remote.timedOut,expiresAt:remote.expiresAt});
    return ()=>{useVideoSession.setState({watermark:undefined,timedOut:false,expiresAt:undefined});};
  },[watermark,remote.timedOut,remote.expiresAt]);
  const source = remote.file && playback(remote.file);
  const [stalled, setStalled] = useState(false);
  if (remote.unlock && !stalled) return <FilePassword key={remote.unlock.sourceId} {...remote.unlock} close={() => setStalled(true)} />;
  if (!remote.file || !source || stalled) {
    const denied = !shared.pending && !shared.file;
    return <Publish error={denied || stalled || remote.failed || (!!remote.file && (!file.owner || !supportsCloudPreview) && !source)} />;
  }
  return <Playback key={remote.file.uri} file={remote.file} source={source} retry={retryVideo}
    onStall={() => setStalled(true)}
    renderVideo={(player, error) => <Publish player={player} error={error} />} />;
}

export function VideoHost({ expand, hidden }: { expand: (id: string) => void; hidden: boolean }) {
  const { request, floating, player, failed, neighbors } = useVideoSession();
  const account = useWorkspace(s => s.mediaAccount);
  const [size, resize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => () => closeVideo(), []);
  if (!request || request.account !== account) return null;
  return <>
    <ResolveVideo key={JSON.stringify([request.file.id, request.file.modified, request.attempt])} request={request} />
    {floating && !hidden && (
      <View pointerEvents="box-none" style={StyleSheet.absoluteFill} onLayout={e => resize(e.nativeEvent.layout)}>
        {size.width > 0 && <MiniPlayer key={request.file.id} {...size} player={player} failed={!!failed}
          expand={() => {
            useWorkspace.setState({ preview: request.file, mediaNeighbors: neighbors });
            expand(request.file.id);
          }} />}
      </View>
    )}
  </>;
}

function createDrag(position: Animated.ValueXY, bounds: Bounds, reduced: boolean, interact: () => void) {
  let start = { x: bounds.right, y: bounds.bottom };
  let last = start;
  function finish() {
    start = floatingPosition(last.x, last.y, bounds, true);
    if (reduced) position.setValue(start);
    else Animated.timing(position, { toValue: start, duration: 200, easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== "web" }).start();
  }
  return PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, g) => g.numberActiveTouches === 1 && Math.hypot(g.dx, g.dy) > 6,
    onPanResponderGrant: () => {
      interact();
      position.stopAnimation(value => { start = last = value; });
    },
    onPanResponderMove: (_, g) => {
      last = floatingPosition(start.x + g.dx, start.y + g.dy, bounds);
      position.setValue(last);
    },
    onPanResponderRelease: finish, onPanResponderTerminate: finish,
  });
}

function MiniPlayer({ width, height, player, failed, expand }: {
  width: number; height: number; player?: VideoPlayer; failed: boolean; expand: () => void;
}) {
  const { top, left, right } = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const { w, h, bounds } = useMemo(() => floatingBounds(width, height, top, left, right), [width, height, top, left, right]);
  const [position] = useState(() => new Animated.ValueXY({ x: bounds.right, y: bounds.bottom }));
  const [enter] = useState(() => new Animated.Value(0));
  const [shown, show] = useState(true);
  const [fade] = useState(() => new Animated.Value(1));
  const [interaction, touch] = useState(0);
  const native = Platform.OS !== "web";
  useEffect(() => {
    const intro = Animated.timing(enter, { toValue: 1, duration: reduced ? 0 : 200,
      easing: Easing.out(Easing.cubic), useNativeDriver: native });
    intro.start();
    return () => intro.stop();
  }, [enter, native, reduced]);
  useEffect(() => {
    const animation = Animated.timing(fade, { toValue: shown ? 1 : 0, duration: reduced ? 0 : 160, useNativeDriver: native });
    animation.start();
    const timer = shown && player && !failed ? setTimeout(() => show(false), 3200) : undefined;
    return () => { clearTimeout(timer); animation.stop(); };
  }, [fade, shown, player, failed, native, reduced, interaction]);
  const pan = useMemo(() => createDrag(position, bounds, reduced, () => touch(n => n + 1)),
    [position, bounds, reduced]);
  useLayoutEffect(() => {
    position.setValue({ x: bounds.right, y: bounds.bottom });
    return () => position.stopAnimation();
  }, [bounds, position]);
  return (
    <Animated.View {...pan.panHandlers} style={[styles.window, { width: w, height: h, opacity: enter,
      transform: [...position.getTranslateTransform(), { scale: enter.interpolate({ inputRange: [0, 1], outputRange: [0.88, 1] }) }] }]}>
      {player && !failed && <VideoView player={player} nativeControls={false} surfaceType="textureView"
        contentFit="contain" style={StyleSheet.absoluteFill} />}
      <ButtonSurface accessibilityLabel={shown ? "Hide mini-player controls" : "Show mini-player controls"}
        style={StyleSheet.absoluteFill} onPress={() => show(value => !value)} />
      <Animated.View pointerEvents={shown ? "box-none" : "none"} accessibilityElementsHidden={!shown}
        importantForAccessibility={shown ? "auto" : "no-hide-descendants"} style={[styles.controls, { opacity: fade }]}>
        <ButtonSurface accessibilityLabel="Expand video" style={styles.button} onPress={expand}>
          <Maximize2 color="white" size={17} />
        </ButtonSurface>
        {failed ? <ButtonSurface accessibilityLabel="Retry video" style={styles.button} onPress={retryVideo}>
          <RotateCcw color="white" size={20} />
        </ButtonSurface> : player ? <MiniPlayback player={player} interact={() => touch(n => n + 1)} />
          : <ActivityIndicator color="white" />}
        <ButtonSurface accessibilityLabel="Close mini-player" style={styles.button} onPress={closeVideo}>
          <X color="white" size={19} />
        </ButtonSurface>
      </Animated.View>
    </Animated.View>
  );
}

function MiniPlayback({ player, interact }: { player: VideoPlayer; interact: () => void }) {
  const { isPlaying } = useEvent(player, "playingChange", { isPlaying: player.playing });
  const Icon = isPlaying ? Pause : Play;
  return <ButtonSurface accessibilityLabel={isPlaying ? "Pause video" : "Play video"} style={styles.button}
    onPress={() => {
      interact();
      if (!isPlaying) {
        const entry = useVideoSession.getState().request?.file;
        if (entry) openMusic(entry);
      }
      if (isPlaying) player.pause();
      else if (player.duration && player.currentTime >= player.duration - 0.1) player.replay();
      else player.play();
    }}>
    <Icon color="white" fill="white" size={21} />
  </ButtonSurface>;
}

const styles = StyleSheet.create({
  window: { position: "absolute", top: 0, left: 0, borderRadius: 16, overflow: "hidden",
    backgroundColor: "#090b10", elevation: 8, borderWidth: 1, borderColor: "#ffffff36" },
  controls: { ...StyleSheet.absoluteFill, flexDirection: "row", alignItems: "center", justifyContent: "space-evenly",
    backgroundColor: "rgba(0,0,0,0.24)" },
  button: { alignItems: "center", justifyContent: "center", backgroundColor: "#090b10a6", width: 42, height: 42, borderRadius: 21 },
});
