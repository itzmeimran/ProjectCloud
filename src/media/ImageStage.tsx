import { useReducedMotion } from "../useMotionPreference";
import { clampPan, doubleTapView, initialView, nearbyTaps, origin, type Point, type Size } from "./photoZoom";
import { ReportMetadata } from "./MediaMetadata";
import { RotateCcw } from "lucide-react-native";
import React, { useEffect, useRef, useState } from "react";
import { Animated, Easing, Platform, ActivityIndicator, View, StyleSheet, Text } from "react-native";
import type { ImageSourcePropType, GestureResponderEvent } from "react-native";
import { Action, ButtonSurface } from "../ui";

export function PhotoProgress() {
  const [visible, show] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => show(true), 350);
    return () => clearTimeout(timer);
  }, []);
  return visible ? <ActivityIndicator size="large" color="white" accessibilityLabel="Loading photo" /> : null;
}

export function ImageStage({
  source,
  toggle,
  dismiss,
  turns = 0,
  placeholder,
  name,
  retrySource,
}: {
  source: ImageSourcePropType;
  toggle?: () => void;
  dismiss?: () => void;
  turns?: number;
  placeholder?: React.ReactNode;
  name: string;
  retrySource?: () => void;
}) {
  const [frame, setFrame] = useState({ width: 1, height: 1 });
  const dimensions = useRef<Size | undefined>(undefined);
  const [error, setError] = useState(false),
    [attempt, retry] = useState(0);
  const reduced = useReducedMotion();
  const [view] = useState(() => ({
    x: new Animated.Value(0), y: new Animated.Value(0), scale: new Animated.Value(1),
  }));
  const [angle]=useState(()=>new Animated.Value(turns*90));
  useEffect(()=>{
    const rotation=Animated.timing(angle,{toValue:turns*90,duration:reduced?0:245,easing:Easing.out(Easing.cubic),useNativeDriver:Platform.OS!=="web"});
    rotation.start();
    return ()=>rotation.stop();
  },[turns,angle,reduced]);
  const animation = useRef<Animated.CompositeAnimation | null>(null);
  const lastTap = useRef(origin);
  const current = useRef(initialView);
  const gesture = useRef({
    start: origin,
    last: origin,
    distance: 0,
    pinched: false,
    moved: false,
  });
  const pinchStart = useRef(0);
  const pinchRatio = useRef(1);
  const tap = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  function imageSize() {
    const image = dimensions.current ?? frame;
    return turns % 2 ? { width: image.height, height: image.width } : image;
  }

  function update(scale: number, offset: Point) {
    animation.current?.stop();
    const bounded = clampPan(offset, scale, frame, imageSize());
    current.current = { scale, offset: bounded };
    view.x.setValue(bounded.x);
    view.y.setValue(bounded.y);
    view.scale.setValue(scale);
  }

  function zoom(point: Point) {
    const next = doubleTapView(current.current.scale, point, frame, imageSize());
    if (reduced) return update(next.scale, next.offset);
    animation.current?.stop();
    current.current = next;
    const timing = (value: Animated.Value, toValue: number) => Animated.timing(value, {
      toValue, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: Platform.OS !== "web",
    });
    const motion = Animated.parallel([
      timing(view.x, next.offset.x), timing(view.y, next.offset.y), timing(view.scale, next.scale),
    ]);
    animation.current = motion;
    motion.start(() => { if (animation.current === motion) animation.current = null; });
  }
  const sourceKey = JSON.stringify(source);
  const loadKey = sourceKey + ":" + attempt;
  const [loaded, setLoaded] = useState("");
  const report = React.useContext(ReportMetadata);
  const active = !!toggle;
  useEffect(() => {
    if (active && loaded === loadKey && dimensions.current) {
      const { width, height } = dimensions.current;
      report({ width, height });
    }
  }, [active, loaded, loadKey, report]);
  function cancelTap() {
    clearTimeout(tap.current);
    tap.current = undefined;
  }
  useEffect(() => () => {
    cancelTap();
    animation.current?.stop();
  }, [active]);
  function begin(e: GestureResponderEvent) {
    const { pageX: x, pageY: y } = e.nativeEvent;
    pinchStart.current = 0;
    pinchRatio.current = 1;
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
    if (animation.current && !b && Math.hypot(a.pageX - g.start.x, a.pageY - g.start.y) < 10) return;
    const { scale, offset } = current.current;
    const point = b
      ? { x: (a.pageX + b.pageX) / 2, y: (a.pageY + b.pageY) / 2 }
      : { x: a.pageX, y: a.pageY };
    if (b) {
      const distance = Math.hypot(b.pageX - a.pageX, b.pageY - a.pageY);
      if (!g.distance && !pinchStart.current && scale === 1 && dismiss) pinchStart.current = distance;
      if (scale > 1) pinchStart.current = 0;
      if (pinchStart.current) pinchRatio.current = distance / pinchStart.current;
      if (pinchStart.current && distance < pinchStart.current) {
        if (!reduced) view.scale.setValue(Math.max(0.7, distance / pinchStart.current));
      } else if (g.distance > 0) {
        const next = Math.max(1, Math.min(5, (scale * distance) / g.distance));
        const ratio = next / scale;
        // Touch locations are relative to the stationary gesture surface.
        const x = (a.locationX + b.locationX - frame.width) / 2;
        const y = (a.locationY + b.locationY - frame.height) / 2;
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
      cancelTap();
    }
  }
  function finish(e: GestureResponderEvent) {
    const g = gesture.current;
    if (g.pinched) {
      if (pinchStart.current && current.current.scale === 1) {
        if (pinchRatio.current <= 0.7 && dismiss) dismiss();
        else Animated.timing(view.scale, { toValue: 1, duration: reduced ? 0 : 165,
          useNativeDriver: Platform.OS !== "web" }).start();
      }
      return;
    }
    if (e.nativeEvent.touches.length) return;
    const dx = e.nativeEvent.pageX - g.start.x;
    const dy = e.nativeEvent.pageY - g.start.y;
    if (g.moved || Math.hypot(dx, dy) > 12) return;
    const point = { x: e.nativeEvent.locationX, y: e.nativeEvent.locationY };
    const double = tap.current !== undefined && nearbyTaps(lastTap.current, point);
    cancelTap();
    if (double) {
      zoom(point);
    } else {
      lastTap.current = point;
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
          setFrame(e.nativeEvent.layout);
          update(1, origin);
        }}
        onStartShouldSetResponder={() => !error}
        onResponderGrant={begin}
        onResponderStart={event => {
          if (event.nativeEvent.touches.length > 1) {
            gesture.current.pinched = true;
            cancelTap();
          }
        }}
        onResponderMove={move}
        onResponderRelease={finish}
        onResponderTerminationRequest={() => current.current.scale === 1 && !gesture.current.pinched}
        onResponderTerminate={() => { cancelTap(); if (pinchStart.current) view.scale.setValue(current.current.scale); }}
      >
        {error ? (
          failure
        ) : (
          <View pointerEvents="none" style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
            {loaded !== loadKey && placeholder && <View style={StyleSheet.absoluteFill}>{placeholder}</View>}
            <Animated.Image
              fadeDuration={0}
              key={loadKey}
              accessibilityLabel={name}
              source={source}
              onLoad={(e) => {
                setLoaded(loadKey);
                const image = e.nativeEvent.source;
                if (image?.width > 0 && image.height > 0)
                  dimensions.current = image;
              }}
              resizeMethod="resize"
              resizeMode="contain"
              onError={() => setError(true)}
              style={{
                width: turns % 2 ? frame.height : "100%",
                height: turns % 2 ? frame.width : "100%",
                transform: [
                  { translateX: view.x },
                  { translateY: view.y },
                  { scale: view.scale },
                  { rotate: angle.interpolate({inputRange:[0,360],outputRange:["0deg","360deg"]}) },
                ],
              }}
            />
            {loaded !== loadKey && <View style={[StyleSheet.absoluteFill, { justifyContent: "center" }]}>
              <PhotoProgress />
            </View>}
          </View>
        )}
      </View>
    </View>
  );
}
