import { useEffect, useState } from "react";
import { Animated, Easing, Platform } from "react-native";
import { useIsFocused } from "@react-navigation/native";
import { useMotionPreference } from "../useMotionPreference";

export function useIllustrationLoop() {
  const focused = useIsFocused();
  const reduced = useMotionPreference();
  const [time] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (reduced !== false || !focused) {
      time.setValue(0.8);
      return;
    }
    time.setValue(0);
    const loop = Animated.loop(Animated.timing(time, {
      toValue: 1, duration: 4800, easing: Easing.linear,
      useNativeDriver: Platform.OS !== "web", isInteraction: false,
    }));
    loop.start();
    return () => loop.stop();
  }, [focused, reduced, time]);

  return (inputRange: number[], outputRange: number[]) =>
    time.interpolate({ inputRange, outputRange, extrapolate: "clamp" });
}
