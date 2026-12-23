import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Animated, BackHandler, Easing, Platform, StyleSheet, View, useWindowDimensions } from "react-native";
import { useFocusEffect, useNavigation, useRoute } from "@react-navigation/native";
import { useReducedMotion } from "../useMotionPreference";

type Tile = React.ComponentRef<typeof View>;
const tiles = new Map<string, Tile>();

export function measureTiles(route: string, add: (id: string, frame: Frame) => void) {
  const prefix = route + "/";
  for (const [key, node] of tiles) {
    if (!key.startsWith(prefix)) continue;
    node.measureInWindow((x, y, width, height) => {
      if (width && height) add(key.slice(prefix.length), { x, y, width, height });
    });
  }
}

// Only gallery tiles register here. The viewer's own filmstrip must never be a target.
export function ThumbnailAnchor({ id }: { id: string }) {
  const key = useRoute().key + "/" + id;
  const ref = useRef<Tile>(null);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    tiles.set(key, node);
    return () => {
      if (tiles.get(key) === node) tiles.delete(key);
    };
  }, [key]);
  return <View ref={ref} collapsable={false} pointerEvents="none" style={StyleSheet.absoluteFill} />;
}

type Frame = { x: number; y: number; width: number; height: number };

function locate(key: string, done: (frame?: Frame) => void) {
  const tile = tiles.get(key);
  if (!tile) {
    done();
    return;
  }
  // A virtualized tile may detach before native measurement returns.
  let active = true;
  function finish(frame?: Frame) {
    if (!active) return;
    active = false;
    clearTimeout(timer);
    done(frame);
  }
  const timer = setTimeout(() => finish(), 90);
  tile.measureInWindow((x, y, width, height) => finish({ x, y, width, height }));
  return () => { active = false; clearTimeout(timer); };
}

export function useThumbnailZoom(id: string, dismiss: () => void) {
  const navigation = useNavigation();
  const route = useRoute();
  const [source] = useState(() => {
    const routes = navigation.getState()?.routes ?? [];
    return routes[routes.findIndex(r => r.key === route.key) - 1]?.key;
  });
  const reduced = useReducedMotion();
  const { width, height } = useWindowDimensions();
  const [progress] = useState(() => new Animated.Value(reduced ? 1 : 0));
  const [openingId] = useState(id);
  const [closingId, close] = useState<string>();
  const [transition, setTransition] = useState<{ frame?: Frame; closing: boolean }>();
  const exit = useRef(dismiss);
  useLayoutEffect(() => { exit.current = dismiss; }, [dismiss]);

  useLayoutEffect(() => {
    if (reduced) {
      progress.setValue(1);
      if (closingId) exit.current();
      return;
    }
    return locate(source + "/" + (closingId ?? openingId), frame => {
      setTransition({ frame, closing: !!closingId });
    });
  }, [openingId, closingId, source, reduced, progress]);

  useLayoutEffect(() => {
    if (!transition || reduced) return;
    const { closing } = transition;
    const animation = Animated.timing(progress, {
      toValue: closing ? 0 : 1, duration: closing ? 245 : 290,
      easing: closing ? Easing.inOut(Easing.cubic) : Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== "web",
    });
    animation.start(({ finished }) => { if (finished && closing) exit.current(); });
    return () => animation.stop();
  }, [transition, progress, reduced]);

  const requestClose = useCallback(() => close(id), [id]);
  useFocusEffect(useCallback(() => {
    const listener = BackHandler.addEventListener("hardwareBackPress", () => {
      requestClose();
      return true;
    });
    return () => listener.remove();
  }, [requestClose]));

  const transforms = useMemo(() => {
    const frame = transition?.frame;
    const x = frame ? frame.x + frame.width / 2 : 0;
    const y = frame ? frame.y + frame.height / 2 : 0;
    const visible = frame && frame.width > 0 && frame.height > 0 && x > 0 && x < width && y > 0 && y < height;
    const sx = visible ? Math.min(frame.width / width, 1) : 0.88;
    const sy = visible ? Math.min(frame.height / height, 1) : 0.88;
    const tween = (from: number, to: number) => progress.interpolate({ inputRange: [0, 1], outputRange: [from, to] });
    // Clip to the tile's aspect ratio while keeping the content uniformly scaled.
    const scaleX = tween(sx, 1);
    const scaleY = tween(sy, 1);
    const scale = tween(Math.max(sx, sy), 1);
    return {
      contentTransform: [
        { scaleX: Animated.divide(scale, scaleX) },
        { scaleY: Animated.divide(scale, scaleY) },
      ],
      style: {
        opacity: progress.interpolate({ inputRange: [0, visible ? 0.38 : 1], outputRange: [0, 1], extrapolate: "clamp" }),
        transform: [
          { translateX: tween(visible ? x - width / 2 : 0, 0) },
          { translateY: tween(visible ? y - height / 2 : 0, 0) },
          { scaleX }, { scaleY },
        ],
      },
    };
  }, [transition, width, height, progress]);
  return { ...transforms, requestClose, closing: !!closingId, progress };
}
