import { useRef } from "react";
import type { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent } from "react-native";
import { nearEnd } from "../services/scrollPage";

// Scroll events cover touch, keyboard and mouse wheels. watchScroll coalesces
// repeated requests while a page is in flight.
export function usePageScroll(more?: () => void) {
  const previous = useRef(0);
  const viewport = useRef(0);
  const content = useRef(0);
  // A tablet can fit an entire page of compact tiles. Until the list can
  // scroll, either measurement may be the last one to arrive.
  const fillViewport = () => {
    if (content.current > 0 && content.current <= viewport.current) more?.();
  };
  const onScroll = ({ nativeEvent: e }: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = e.contentOffset.y;
    if (more && nearEnd(y, previous.current, e.layoutMeasurement.height, e.contentSize.height)) more();
    previous.current = y;
  };
  return {
    onScroll,
    scrollEventThrottle: 64,
    onLayout: (event: LayoutChangeEvent) => {
      viewport.current = event.nativeEvent.layout.height;
      fillViewport();
    },
    onContentSizeChange: (_width: number, height: number) => {
      content.current = height;
      fillViewport();
    },
  };
}
