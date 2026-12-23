import * as NavigationBar from "expo-navigation-bar";
import React, { useContext, useEffect, useMemo, useState } from "react";
import { Animated, Easing, Platform, StyleSheet } from "react-native";
import { useReducedMotion } from "../useMotionPreference";

export const Scrubbing = React.createContext<[boolean, (active: boolean) => void]>([false, () => {}]);
export const MediaVisibility = React.createContext<[boolean, React.Dispatch<React.SetStateAction<boolean>>]>([true, () => {}]);
export const ZoomProgress = React.createContext<Animated.Value | null>(null);
const Opacity = React.createContext<Animated.Value | number>(1);

export function MediaChrome({ children }: React.PropsWithChildren) {
  const scrubbing = useState(false);
  const visibility = useState(true);
  const [visible] = visibility;
  const [opacity] = useState(() => new Animated.Value(1));
  const reduced = useReducedMotion();
  useEffect(() => {
    if (Platform.OS !== "android" || visible) return;
    let active = true;
    let restore = false;
    void NavigationBar.getVisibilityAsync().then(previous => {
      if (!active || previous !== "visible") return;
      restore = true;
      return NavigationBar.setVisibilityAsync("hidden");
    }).catch(() => {});
    return () => {
      active = false;
      if (restore) void NavigationBar.setVisibilityAsync("visible").catch(() => {});
    };
  }, [visible]);

  useEffect(() => {
    const toValue = visible ? 1 : 0;
    if (reduced) {
      opacity.setValue(toValue);
      return;
    }
    const fade = Animated.timing(opacity, {
      toValue, duration: 200, easing: Easing.inOut(Easing.quad),
      useNativeDriver: Platform.OS !== "web",
    });
    fade.start();
    return () => fade.stop();
  }, [opacity, visible, reduced]);

  return (
    <MediaVisibility.Provider value={visibility}>
      <Scrubbing.Provider value={scrubbing}>
        <Opacity.Provider value={opacity}>{children}</Opacity.Provider>
      </Scrubbing.Provider>
    </MediaVisibility.Provider>
  );
}

// Keep controls mounted so a tap can reverse a fade without resetting the strip.
export function MediaOverlay({ children }: React.PropsWithChildren) {
  const [visible] = useContext(MediaVisibility);
  const fade = useContext(Opacity);
  const zoom = useContext(ZoomProgress);
  const opacity = useMemo(() => zoom ? Animated.multiply(fade, zoom.interpolate({
    inputRange: [0.65, 1], outputRange: [0, 1], extrapolate: "clamp",
  })) : fade, [fade, zoom]);
  return (
    <Animated.View style={[StyleSheet.absoluteFill, { opacity }]}
      pointerEvents={visible ? "box-none" : "none"}
      accessibilityElementsHidden={!visible}
      importantForAccessibility={visible ? "auto" : "no-hide-descendants"}>
      {children}
    </Animated.View>
  );
}
