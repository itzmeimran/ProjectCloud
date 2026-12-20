import { RotateCcw } from "lucide-react-native";
import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Animated, Platform, View, StyleSheet, Text } from "react-native";
import type { ImageSourcePropType, GestureResponderEvent } from "react-native";
import { Action, ButtonSurface } from "../ui";

type Point = { x: number; y: number };
type Size = { width: number; height: number };
const origin = { x: 0, y: 0 };
const initialView = { scale: 1, offset: origin };
function clampPan(offset: Point, scale: number, frame: Size, image: Size) {
  const fit = Math.min(frame.width / image.width, frame.height / image.height);
  function axis(value: number, pixels: number, viewport: number) {
    const limit = Math.max(0, (pixels * fit * scale - viewport) / 2);
    return Math.min(limit, Math.max(-limit, value));
  }
  return {
    x: axis(offset.x, image.width, frame.width),
    y: axis(offset.y, image.height, frame.height),
  };
}
export function ImageStage({
  source,
  toggle,
  reduceMotion,
  turns = 0,
  placeholder,
  name,
  step,
  retrySource,
}: {
  source: ImageSourcePropType;
  toggle?: () => void;
  reduceMotion?: boolean;
  turns?: number;
  placeholder?: React.ReactNode;
  name: string;
  step: (n: number) => void;
  retrySource?: () => void;
}) {
  const frame = useRef({ width: 1, height: 1 });
  const dimensions = useRef<Size | undefined>(undefined);
  const [error, setError] = useState(false),
    [attempt, retry] = useState(0);
  const [view, renderView] = useState(initialView);
  const current = useRef(initialView);
  const gesture = useRef({
    start: origin,
    last: origin,
    distance: 0,
    pinched: false,
    moved: false,
  });
  const tap = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const opacity = useRef(new Animated.Value(1)).current;
  function update(scale: number, offset: Point) {
    const image = dimensions.current ?? frame.current;
    current.current = {
      scale,
      offset: clampPan(
        offset,
        scale,
        frame.current,
        turns % 2 ? { width: image.height, height: image.width } : image,
      ),
    };
    renderView(current.current);
  }
  const sourceKey = JSON.stringify(source);
  const loadKey = sourceKey + ":" + attempt;
  const [loaded, setLoaded] = useState("");
  useEffect(() => {
    current.current = initialView;
    renderView(initialView);
    dimensions.current = undefined;
    setError(false);
    return () => {
      clearTimeout(tap.current);
      tap.current = undefined;
      opacity.stopAnimation();
    };
  }, [sourceKey, opacity]);
  useEffect(() => {
    current.current = initialView;
    renderView(initialView);
  }, [turns]);
  function begin(e: GestureResponderEvent) {
    const { pageX: x, pageY: y } = e.nativeEvent;
    gesture.current = {
      start: { x, y },
      last: { x, y },
      distance: 0,
      pinched: false,
      moved: false,
    };
  }
  function move(e: GestureResponderEvent) {
    const [a, b] = e.nativeEvent.touches;
    if (!a) return;
    const g = gesture.current;
    const { scale, offset } = current.current;
    const point = b
      ? { x: (a.pageX + b.pageX) / 2, y: (a.pageY + b.pageY) / 2 }
      : { x: a.pageX, y: a.pageY };
    if (b) {
      const distance = Math.hypot(b.pageX - a.pageX, b.pageY - a.pageY);
      if (g.distance > 0) {
        const next = Math.max(1, Math.min(5, (scale * distance) / g.distance));
        const ratio = next / scale;
        // Touch locations are relative to the stationary gesture surface.
        const x = (a.locationX + b.locationX - frame.current.width) / 2;
        const y = (a.locationY + b.locationY - frame.current.height) / 2;
        update(next, {
          x: x + (offset.x - x + point.x - g.last.x) * ratio,
          y: y + (offset.y - y + point.y - g.last.y) * ratio,
        });
      }
      g.distance = distance;
      g.pinched = true;
    } else {
      if (scale > 1 && !g.distance) {
        update(scale, {
          x: offset.x + point.x - g.last.x,
          y: offset.y + point.y - g.last.y,
        });
      }
      g.distance = 0;
    }
    g.last = point;
    if (
      g.pinched ||
      Math.hypot(point.x - g.start.x, point.y - g.start.y) > 10
    ) {
      g.moved = true;
      clearTimeout(tap.current);
      tap.current = undefined;
    }
  }
  function finish(e: GestureResponderEvent) {
    const g = gesture.current;
    if (g.pinched) return;
    const dx = e.nativeEvent.pageX - g.start.x;
    const dy = e.nativeEvent.pageY - g.start.y;
    if (
      current.current.scale === 1 &&
      Math.abs(dx) > 60 &&
      Math.abs(dx) > Math.abs(dy)
    ) {
      step(dx < 0 ? 1 : -1);
      return;
    }
    if (g.moved || Math.hypot(dx, dy) > 12) return;
    if (tap.current !== undefined) {
      clearTimeout(tap.current);
      tap.current = undefined;
      if (current.current.scale > 1) update(1, origin);
      else
        update(2, {
          x: frame.current.width / 2 - e.nativeEvent.locationX,
          y: frame.current.height / 2 - e.nativeEvent.locationY,
        });
    } else {
      tap.current = setTimeout(() => {
        tap.current = undefined;
        toggle?.();
      }, 280);
    }
  }
  const failure = (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
      {placeholder && <View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: 0.4 }]}>{placeholder}</View>}
      {toggle && (
        <ButtonSurface
          accessibilityLabel="Toggle photo controls"
          onPress={toggle}
          style={StyleSheet.absoluteFill}
        />
      )}
      <View pointerEvents="none">
        <Text style={{ color: "white" }}>Could not load the full image.</Text>
      </View>
      <Action
        overlay
        icon={RotateCcw}
        title="Retry"
        onPress={() => {
          setError(false);
          if (retrySource) retrySource();
          else retry(attempt + 1);
        }}
      />
    </View>
  );
  return (
    <View
      style={{ flex: 1 }}
      accessible={!error}
      accessibilityRole="imagebutton"
      accessibilityLabel={name + ", toggle photo controls"}
      onAccessibilityTap={toggle}
      accessibilityActions={[{ name: "activate" }]}
      onAccessibilityAction={toggle}
    >
      <View
        style={{ flex: 1, overflow: "hidden" }}
        onLayout={(e) => {
          frame.current = e.nativeEvent.layout;
          update(current.current.scale, current.current.offset);
        }}
        onStartShouldSetResponder={() => !error}
        onResponderGrant={begin}
        onResponderMove={move}
        onResponderRelease={finish}
        onResponderTerminationRequest={() => false}
      >
        {error ? (
          failure
        ) : (
          <View pointerEvents="none" style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
            {loaded !== loadKey && placeholder && <View style={StyleSheet.absoluteFill}>{placeholder}</View>}
            <Animated.Image
              key={loadKey}
              accessibilityLabel={name}
              source={source}
              onLoad={(e) => {
                setLoaded(loadKey);
                const image = e.nativeEvent.source;
                if (image?.width > 0 && image.height > 0)
                  dimensions.current = image;
                if (reduceMotion) return;
                opacity.setValue(0);
                Animated.timing(opacity, {
                  toValue: 1,
                  duration: 180,
                  useNativeDriver: Platform.OS !== "web",
                }).start();
              }}
              resizeMethod="resize"
              resizeMode="contain"
              onError={() => setError(true)}
              style={{
                opacity,
                width: turns % 2 ? frame.current.height : "100%",
                height: turns % 2 ? frame.current.width : "100%",
                transform: [
                  { translateX: view.offset.x },
                  { translateY: view.offset.y },
                  { scale: view.scale },
                  { rotate: `${turns * 90}deg` },
                ],
              }}
            />
            {loaded !== loadKey && <View style={[StyleSheet.absoluteFill, { justifyContent: "center" }]}>
              <ActivityIndicator size="large" color="white" accessibilityLabel="Loading photo" />
            </View>}
          </View>
        )}
      </View>
    </View>
  );
}
