import type { VideoPlayer } from "expo-video";
import { ScrubPreview } from "./ScrubPreview";
import React, { useContext, useEffect, useState } from "react";
import { Animated, Easing, Platform, StyleSheet, Text, View } from "react-native";
import { useReducedMotion } from "../useMotionPreference";
import { ProtectMediaTouch } from "./MediaPager";
import { clock, seekTime, timeAt } from "./videoTime";

export function VideoTimeline({ player, time, duration, buffered, seek, onDrag }: {
  player: VideoPlayer; time: number; duration: number; buffered: number;
  seek: (seconds: number) => void; onDrag: (active: boolean) => void;
}) {
  const protect = useContext(ProtectMediaTouch);
  const reduced = useReducedMotion();
  const [width, measure] = useState(0);
  const [preview, setPreview] = useState({ time: 0, active: false });
  const dragging = preview.active;
  const current = dragging ? preview.time : seekTime(time, duration);
  const position = duration ? width * current / duration : 0;
  const [thumb] = useState(() => new Animated.Value(1));
  const [offset] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const animation = Animated.timing(thumb, {
      toValue: dragging ? 1.45 : 1, duration: reduced ? 0 : 150,
      easing: Easing.out(Easing.cubic), useNativeDriver: Platform.OS !== "web",
    });
    animation.start();
    return () => animation.stop();
  }, [dragging, reduced, thumb]);

  useEffect(() => {
    if (dragging || reduced) {
      offset.setValue(position);
      return;
    }
    const animation = Animated.timing(offset, {
      toValue: position, duration: 210, easing: Easing.linear, useNativeDriver: Platform.OS !== "web",
    });
    animation.start();
    return () => animation.stop();
  }, [dragging, position, reduced, offset]);

  function finish(x?: number) {
    if (x !== undefined) seek(timeAt(x, width, duration));
    setPreview(last => ({ ...last, active: false }));
    onDrag(false);
  }
  return (
    <View style={styles.row}>
      <Text style={styles.time}>{clock(current)}</Text>
      <View style={styles.touch} accessible accessibilityRole="adjustable" accessibilityLabel="Video position"
        accessibilityValue={{ min: 0, max: duration, now: current, text: clock(current) + " of " + clock(duration) }}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={e => seek(current + (e.nativeEvent.actionName === "increment" ? 10 : -10))}
        onLayout={e => measure(e.nativeEvent.layout.width)}
        onTouchStart={protect}
        onStartShouldSetResponder={() => duration > 0 && width > 0}
        onResponderGrant={e => {
          protect();
          onDrag(true);
          setPreview({ time: timeAt(e.nativeEvent.locationX, width, duration), active: true });
        }}
        onResponderMove={e => setPreview({ time: timeAt(e.nativeEvent.locationX, width, duration), active: true })}
        onResponderRelease={e => finish(e.nativeEvent.locationX)}
        onResponderTerminate={() => finish()}>
        <ScrubPreview player={player} duration={duration} time={preview.time} active={dragging} width={width} />
        <View pointerEvents="none" style={styles.track}>
          <View style={[styles.buffer, { width: duration ? width * seekTime(buffered, duration) / duration : 0 }]} />
          <Animated.View style={[styles.fill, { left: -width, width, transform: [{ translateX: offset }] }]} />
        </View>
        <Animated.View pointerEvents="none" style={[styles.thumb, { transform: [{ translateX: offset }, { scale: thumb }] }]} />
      </View>
      <Text style={styles.time}>{clock(duration)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { height: 56, flexDirection: "row", alignItems: "center", paddingHorizontal: 18, gap: 16, backgroundColor: "rgba(10,12,16,0.78)" },
  time: { color: "white", fontSize: 12, fontWeight: "500", fontVariant: ["tabular-nums"] },
  touch: { flex: 1, height: 48, justifyContent: "center" },
  track: { height: 4, borderRadius: 2, backgroundColor: "#ffffff38", overflow: "hidden" },
  buffer: { height: 4, backgroundColor: "#ffffff50" },
  fill: { position: "absolute", height: 4, backgroundColor: "#c8ceff" },
  thumb: { position: "absolute", left: -6, top: 18, width: 12, height: 12, borderRadius: 6, backgroundColor: "white" },
});
