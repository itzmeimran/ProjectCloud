import React, { useEffect, useMemo, useState } from "react";
import { Animated, Easing, Platform, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import type { VideoPlayer, VideoThumbnail } from "expo-video";
import { useReducedMotion } from "../useMotionPreference";
import { frameTime, scrubFrames } from "./scrubFrames";
import { clock } from "./videoTime";

export function ScrubPreview({ player, time, duration, width, active }: {
  player: VideoPlayer; time: number; active: boolean; duration: number; width: number;
}) {
  const reduced = useReducedMotion();
  const [fade] = useState(() => new Animated.Value(0));
  const [frame, setFrame] = useState<VideoThumbnail>();
  const sampler = useMemo(() => scrubFrames<VideoThumbnail>(async seconds => {
    const frames = await player.generateThumbnailsAsync([seconds], { maxWidth: 320, maxHeight: 200 });
    return frames[0];
  }, setFrame), [player]);
  const sample = active ? frameTime(time, duration) : undefined;

  useEffect(() => () => sampler.cancel(), [sampler]);
  useEffect(() => {
    if (sample === undefined) sampler.cancel();
    else if (Platform.OS !== "web") sampler.request(sample);
  }, [sampler, sample]);

  useEffect(() => {
    const animation = Animated.timing(fade, {
      toValue: active ? 1 : 0, duration: reduced ? 0 : active ? 145 : 110,
      easing: Easing.out(Easing.cubic), useNativeDriver: Platform.OS !== "web",
    });
    animation.start(({ finished }) => { if (finished && !active) setFrame(undefined); });
    return () => animation.stop();
  }, [active, fade, reduced]);

  const size = Math.min(144, width);
  const x = duration > 0 ? width * time / duration : 0;
  const left = Math.max(0, Math.min(width - size, x - size / 2));
  return (
    <Animated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={[styles.bubble, { left, width: size, opacity: fade,
        backgroundColor: frame ? "#101218" : "transparent", borderWidth: frame ? 1 : 0,
        transform: [{ translateY: fade.interpolate({ inputRange: [0, 1], outputRange: [7, 0] }) }],
      }]}>
      {frame && <Image source={frame} cachePolicy="none" contentFit="contain" transition={reduced ? 0 : 65}
        style={StyleSheet.absoluteFill} />}
      <View style={styles.badge}>
        <Text style={styles.time}>{clock(time)}</Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  bubble: { position: "absolute", bottom: 54, aspectRatio: 16 / 9, alignItems: "center",
    justifyContent: "flex-end", borderRadius: 12, overflow: "hidden", borderColor: "#ffffff55" },
  badge: { paddingVertical: 3, paddingHorizontal: 8, marginBottom: 5, borderRadius: 10, backgroundColor: "#080910bf" },
  time: { color: "white", fontVariant: ["tabular-nums"], fontSize: 12, fontWeight: "600" },
});
