import { useEffect, useState } from "react";
import { AccessibilityInfo, Platform } from "react-native";

export function useReducedMotion() {
  return useMotionPreference() ?? true;
}

export function useMotionPreference() {
  const [reduce, set] = useState<boolean>();
  useEffect(() => {
    if (Platform.OS === "web") {
      const media = window.matchMedia("(prefers-reduced-motion: reduce)");
      const update = () => set(media.matches);
      update();
      media.addEventListener("change", update);
      return () => media.removeEventListener("change", update);
    }
    let alive = true;
    const subscription = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      set,
    );
    AccessibilityInfo.isReduceMotionEnabled()
      .then((v) => {
        if (alive) set(v);
      })
      .catch(() => { if (alive) set(true); });
    return () => {
      alive = false;
      subscription.remove();
    };
  }, []);
  return reduce;
}
