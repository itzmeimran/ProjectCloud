import { useRef, useState } from "react";
import { Animated, Easing, LayoutAnimation, Platform, type GestureResponderEvent } from "react-native";
import { useReducedMotion } from "../useMotionPreference";

function distance({ nativeEvent: { touches } }: GestureResponderEvent) {
  const [a, b] = touches;
  return b ? Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY) : 0;
}

export function usePhotoZoom(enabled: boolean, base: number) {
  const reduced = useReducedMotion();
  const [scale] = useState(() => new Animated.Value(1));
  const [zoom, setZoom] = useState<number>();
  const [pinching, setPinching] = useState(false);
  const gesture = useRef({ start: 0, factor: 1 });
  const [anchor,setAnchor]=useState<string>();
  const touched=useRef<string|undefined>(undefined);
  const firstTouch = useRef<number | undefined>(undefined);
  const limit = (n: number) => Math.max(2, Math.min(5, Math.round(n)));
  const columns = enabled ? limit(zoom ?? base) : base;
  function capture(event: GestureResponderEvent) {
    const { touches } = event.nativeEvent;
    return enabled && touches.length === 2 && touches.some(t => t.identifier === firstTouch.current);
  }
  function finish(cancelled: boolean) {
    const { start, factor } = gesture.current;
    if (!start) return;
    gesture.current.start = 0;
    const next = cancelled ? columns : limit(columns / factor);
    if (next !== columns) {
      if (!reduced) LayoutAnimation.configureNext({
        duration: 210,
        update: { type: "easeInEaseOut" },
        create: { type: "easeOut", property: "opacity" },
        delete: { type: "easeIn", property: "opacity" },
      });
      setAnchor(touched.current);
      setZoom(next);
    }
    setPinching(false);
    if (reduced) scale.setValue(1);
    else Animated.timing(scale, {
      toValue: 1, duration: 210, easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== "web", isInteraction: false,
    }).start();
  }
  return {
    columns, pinching, scale, anchor,
    startOnTile(event: GestureResponderEvent,id:string) {
      const { touches } = event.nativeEvent;
      if (touches.length === 1){firstTouch.current=touches[0].identifier;touched.current=id;}
    },
    handlers: {
      onTouchEnd() { firstTouch.current = undefined; },
      onTouchCancel() { firstTouch.current = undefined; },
      onStartShouldSetResponderCapture: capture,
      onMoveShouldSetResponderCapture: capture,
      onResponderGrant(event: GestureResponderEvent) {
        scale.stopAnimation();
        gesture.current = { start: Math.max(1, distance(event)), factor: 1 };
        setPinching(true);
      },
      onResponderMove(event: GestureResponderEvent) {
        const span = distance(event);
        const pinch = gesture.current;
        if (!span || !pinch.start) return;
        pinch.factor = Math.max(0.5, Math.min(2.5, span / pinch.start));
        if (!reduced) scale.setValue(Math.pow(pinch.factor, 0.26));
      },
      onResponderEnd(event: GestureResponderEvent) {
        if (event.nativeEvent.touches.length < 2) finish(false);
      },
      onResponderRelease: () => finish(false),
      onResponderTerminationRequest: () => false,
      onResponderTerminate: () => finish(true),
    },
  };
}
