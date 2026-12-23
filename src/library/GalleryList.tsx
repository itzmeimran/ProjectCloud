import React, { useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Animated, Easing, FlatList, Platform, StyleSheet, Text, View, type FlatListProps } from "react-native";
import { ChevronsUpDown } from "lucide-react-native";
import { fonts, typeSize, useColors } from "../ui";
import { useReducedMotion } from "../useMotionPreference";
import type { BrowseRow } from "./browseLayouts";
import { fraction, timelineDate, timelineRange } from "./galleryTimeline";

type TimelineHandle = {
  measure: (viewport?: number, content?: number) => void;
  scroll: (offset: number) => void;
  visible: (first: number) => void;
};

const viewabilityConfig = { viewAreaCoveragePercentThreshold: 1 };

// Scroll and viewability updates stay inside the overlay, away from tile rendering.
export function GalleryList({ gallery, recent, pinching, anchor,columns,preview, ...props }: FlatListProps<BrowseRow> & {
  anchor?:string;columns?:number;preview?:(id?:string)=>void;gallery: boolean; recent: boolean; pinching: boolean;
}) {
  const list = useRef<FlatList<BrowseRow>>(null);
  const retry=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
  const target=useRef<number|undefined>(undefined);
  const previous=useRef(columns);
  useEffect(()=>{
    const changed=columns!==previous.current;
    previous.current=columns;
    if(!changed||!anchor||!gallery)return;
    const index=Array.from(props.data??[]).findIndex(r=>r.items.some(f=>f.id===anchor));
    if(index<0)return;
    target.current=index;
    const frame=requestAnimationFrame(()=>list.current?.scrollToIndex({index,animated:false,viewPosition:0.45}));
    return ()=>{cancelAnimationFrame(frame);clearTimeout(retry.current);target.current=undefined};
  },[anchor,columns,gallery,props.data]);
  const [candidate,setCandidate]=useState<string>();
  useEffect(()=>{
    if(!preview||!candidate||pinching)return;
    const timer=setTimeout(()=>preview(candidate),2400);
    return ()=>{clearTimeout(timer);preview(undefined)};
  },[candidate,preview,pinching]);
  const timeline = useRef<TimelineHandle>(null);
  const onVisible = useCallback<NonNullable<FlatListProps<BrowseRow>["onViewableItemsChanged"]>>(({ viewableItems }) => {
    const first = viewableItems[0]?.index;
    setCandidate(viewableItems.flatMap(r=>r.item.items).find(f=>f.kind==="video"&&!f.shared)?.id);
    if (first != null) timeline.current?.visible(first);
  }, []);
  if (!gallery) return <FlatList {...props} />;
  return <>
    <FlatList {...props} ref={list}
      onScrollToIndexFailed={({index,averageItemLength})=>{
        if(target.current!==index)return;
        list.current?.scrollToOffset({offset:index*averageItemLength,animated:false});
        target.current=undefined;
        retry.current=setTimeout(()=>list.current?.scrollToIndex({index,animated:false,viewPosition:0.45}),160);
      }} showsVerticalScrollIndicator={false} scrollEventThrottle={16}
      viewabilityConfig={viewabilityConfig} onViewableItemsChanged={onVisible}
      onLayout={event => {
        props.onLayout?.(event);
        timeline.current?.measure(event.nativeEvent.layout.height);
      }}
      onContentSizeChange={(width, height) => {
        props.onContentSizeChange?.(width, height);
        timeline.current?.measure(undefined, height);
      }}
      onScroll={event => {
        props.onScroll?.(event);
        timeline.current?.scroll(event.nativeEvent.contentOffset.y);
      }} />
    <Timeline ref={timeline} rows={props.data} recent={recent} pinching={pinching}
      seek={offset => list.current?.scrollToOffset({ offset, animated: false })} />
  </>;
}

const Timeline = React.forwardRef<TimelineHandle, {
  rows: FlatListProps<BrowseRow>["data"]; recent: boolean; pinching: boolean; seek: (offset: number) => void;
}>(function Timeline({ rows, recent, pinching, seek }, ref) {
  const c = useColors();
  const reduced = useReducedMotion();
  const [first, setFirst] = useState(0);
  const [enabled, enable] = useState(false);
  const [y] = useState(() => new Animated.Value(0));
  const [fade] = useState(() => new Animated.Value(0));
  const metrics = useRef({ viewport: 0, content: 0, offset: 0 });
  const drag = useRef<{ start: number; thumb: number; scroll: number; travel: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const shown = useRef(false);
  const date = timelineDate(rows?.[first]?.items[0], recent);

  function reveal(show: boolean) {
    if (shown.current === show) return;
    shown.current = show;
    Animated.timing(fade, {
      toValue: show ? 1 : 0, duration: reduced ? 0 : show ? 120 : 220,
      easing: Easing.out(Easing.cubic), isInteraction: false, useNativeDriver: Platform.OS !== "web",
    }).start();
  }
  function activity() {
    clearTimeout(timer.current);
    reveal(true);
    if (!drag.current) timer.current = setTimeout(() => reveal(false), 800);
  }
  function sync(smooth = false) {
    const { viewport, content, offset } = metrics.current;
    const { travel, scroll } = timelineRange(viewport, content);
    if (drag.current) return;
    const position = fraction(offset, scroll) * travel;
    if (!smooth || reduced) y.setValue(position);
    else Animated.timing(y, {
      toValue: position, duration: 180, easing: Easing.out(Easing.cubic),
      isInteraction: false, useNativeDriver: Platform.OS !== "web",
    }).start();
  }
  useImperativeHandle(ref, () => ({
    measure(viewport, content) {
      const m = metrics.current;
      if (viewport !== undefined) m.viewport = viewport;
      if (content !== undefined) m.content = content;
      const range = timelineRange(m.viewport, m.content);
      enable(range.travel > 0 && range.scroll > 1);
      sync(true);
    },
    scroll(offset) {
      const m = metrics.current;
      const next = Math.max(0, Math.min(offset, m.content - m.viewport));
      if (next === m.offset) return;
      m.offset = next;
      if (!drag.current) {
        sync();
        if (!pinching) activity();
      }
    },
    visible: setFirst,
  }));
  useEffect(() => () => { clearTimeout(timer.current); fade.stopAnimation(); y.stopAnimation(); }, [fade, y]);
  useEffect(() => {
    if (pinching || !enabled) {
      drag.current = null;
      clearTimeout(timer.current);
      shown.current = false;
      fade.setValue(0);
    }
  }, [pinching, enabled, fade]);
  function finish() {
    drag.current = null;
    sync(true);
    activity();
  }
  if (!enabled || pinching || !rows?.length) return null;
  return (
    <Animated.View pointerEvents="box-none" style={[styles.overlay, { transform: [{ translateY: y }] }]}>
      {!!date && (
        <Animated.View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden style={[styles.date, { backgroundColor: c.ink, opacity: fade,
            transform: [{ translateX: fade.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] }]}>
          <Text numberOfLines={1} style={{ color: c.card, fontFamily: fonts.bold, fontSize: typeSize(12) }}>{date}</Text>
        </Animated.View>
      )}
      <View style={styles.grip} accessible accessibilityRole="adjustable" accessibilityLabel="Gallery timeline"
        accessibilityValue={{ text: date }} accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={event => {
          const { viewport, content, offset } = metrics.current;
          const step = event.nativeEvent.actionName === "increment" ? 1 : -1;
          seek(Math.min(content - viewport, Math.max(0, offset + viewport * step)));
          activity();
        }}
        onStartShouldSetResponder={e => e.nativeEvent.touches.length === 1}
        onResponderGrant={event => {
          const { viewport, content, offset } = metrics.current;
          const { scroll, travel } = timelineRange(viewport, content);
          drag.current = { start: event.nativeEvent.pageY, thumb: fraction(offset, scroll) * travel, scroll, travel };
          activity();
        }}
        onResponderMove={event => {
          const d = drag.current;
          if (!d || event.nativeEvent.touches.length !== 1) return;
          const progress = fraction(d.thumb + event.nativeEvent.pageY - d.start, d.travel);
          y.setValue(progress * d.travel);
          metrics.current.offset = progress * d.scroll;
          seek(metrics.current.offset);
        }}
        onResponderRelease={finish} onResponderTerminate={finish}>
        <View style={[styles.line, { backgroundColor: c.muted }]} />
        <Animated.View style={[styles.handle, { backgroundColor: c.accent, opacity: fade }]}>
          <ChevronsUpDown color="white" size={15} strokeWidth={2} />
        </Animated.View>
      </View>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  overlay: { position: "absolute", top: 12, right: 0, height: 52, flexDirection: "row", alignItems: "center", gap: 6 },
  grip: { width: 22, height: 52, alignItems: "center", justifyContent: "center" },
  line: { width: 4, height: 34, borderRadius: 2, opacity: 0.6 },
  handle: { position: "absolute", width: 18, height: 42, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  date: { paddingHorizontal: 13, paddingVertical: 8, borderRadius: 18, maxWidth: 220 },
});
