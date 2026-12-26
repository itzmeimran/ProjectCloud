import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Animated, PanResponder, StyleSheet, Text, View, type ScrollViewProps } from "react-native";
import { ArrowDown, Cloud } from "lucide-react-native";
import { useColors } from "./ui";
import { useReducedMotion } from "./useMotionPreference";

type RefreshList = ScrollViewProps & { refreshing?: boolean; onRefresh?: (() => void) | null };
const threshold = 112;
const distance = (dy: number) => Math.max(0, Math.min(150, dy <= threshold ? dy * 0.65 : 73 + (dy - threshold) * 0.24));

export function PullReveal({ children }: { children: React.ReactElement<RefreshList> }) {
  const colors = useColors();
  const reduced = useReducedMotion();
  const { refreshing, onRefresh, scrollEnabled, onScroll } = children.props;
  const [offset] = useState(() => new Animated.Value(0));
  const [ready, setReady] = useState(false);
  const top = useRef(true);
  const eligible = useRef(false);
  const active = useRef(false);
  const enabled = !!onRefresh && !refreshing && scrollEnabled !== false;

  const latest = useRef({ enabled, onRefresh, reduced });
  latest.current = { enabled, onRefresh, reduced };

  function settle(y: number) {
    Animated.timing(offset, { toValue: y, duration: latest.current.reduced ? 0 : 190, useNativeDriver: true }).start();
  }
  function cancel() {
    active.current = false;
    setReady(false);
    settle(0);
  }
  useEffect(() => {
    if (!enabled) {
      active.current = false;
      setReady(false);
    }
    if (!active.current) settle(refreshing && onRefresh ? 60 : 0);
  }, [enabled, refreshing, !!onRefresh, reduced]);

  const [pan] = useState(() => PanResponder.create({
    onStartShouldSetPanResponderCapture: () => {
      eligible.current = latest.current.enabled && top.current;
      return false;
    },
    onMoveShouldSetPanResponderCapture: (_, g) => {
      if (g.numberActiveTouches !== 1 || g.dy < -5 || Math.abs(g.dx) > Math.max(8, g.dy)) eligible.current = false;
      return eligible.current && latest.current.enabled && top.current && g.dy > 7 && g.dy > Math.abs(g.dx) * 1.4;
    },
    onPanResponderGrant: () => {
      active.current = true;
      offset.stopAnimation();
    },
    onPanResponderMove: (_, g) => {
      if (!active.current) return;
      if (g.numberActiveTouches !== 1) return cancel();
      offset.setValue(distance(g.dy));
      setReady(g.dy >= threshold);
    },
    onPanResponderRelease: (_, g) => {
      if (!active.current) return;
      cancel();
      if (latest.current.enabled && g.dy >= threshold) latest.current.onRefresh?.();
    },
    onPanResponderTerminate: cancel,
  }));

  return (
    <View style={styles.clip} {...pan.panHandlers}>
      <Animated.View style={{ flex: 1, transform: [{ translateY: offset }] }}>
        <View pointerEvents="none" style={[styles.panel, { backgroundColor: colors.accent }]}>
          <View style={styles.row}>
            {refreshing ? <ActivityIndicator color={colors.bg}/> : ready ? <Cloud color={colors.bg}/> : <ArrowDown color={colors.bg}/>}
            <Text accessibilityLiveRegion="polite" style={{ color: colors.bg, fontWeight: "600" }}>
              {refreshing ? "Refreshing ProjectCloud" : ready ? "Release to refresh" : "Pull to refresh"}
            </Text>
          </View>
        </View>
        {React.cloneElement(children, {
          refreshing: undefined, onRefresh: undefined,
          bounces: onRefresh ? false : children.props.bounces,
          overScrollMode: onRefresh ? "never" : children.props.overScrollMode,
          scrollEventThrottle: 16,
          onScroll: event => {
            top.current = event.nativeEvent.contentOffset.y <= 0;
            onScroll?.(event);
          },
        })}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  clip: { flex: 1, overflow: "hidden" },
  panel: { position: "absolute", top: -160, left: 0, right: 0, height: 160, justifyContent: "flex-end" },
  row: { height: 60, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10 },
});
