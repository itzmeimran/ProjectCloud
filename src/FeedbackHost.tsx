import React, { useEffect, useState } from "react";
import { Animated, Platform, StyleSheet, Text } from "react-native";
import { Undo2, CircleCheck, X } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { report, ButtonSurface, Action, Label, Sheet, fonts, typeSize, useColors } from "./ui";
import { useFeedback } from "./feedback";
import { useReducedMotion } from "./useMotionPreference";
import { useWorkspace } from "./services/workspace";

export function FeedbackHost() {
  const message = useFeedback(s => s.message);
  const account=useWorkspace(s=>s.mediaAccount);
  const locked = useWorkspace(s => s.locked);
  const c = useColors();
  const { top } = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const [opacity] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (message?.kind !== "success") return;
    const timing = (toValue: number) => Animated.timing(opacity, {
      toValue, duration: reduced ? 0 : 180, useNativeDriver: Platform.OS !== "web",
    });
    opacity.setValue(0);
    const motion = Animated.sequence([timing(1), Animated.delay(message.undo?6500:2500), timing(0)]);
    motion.start(({ finished }) => {
      if (finished && useFeedback.getState().message === message) useFeedback.setState({ message: undefined });
    });
    return () => motion.stop();
  }, [message, opacity, reduced]);
  if (!message || locked || (message.account && message.account!==account)) return null;
  const close = () => useFeedback.setState({ message: undefined });
  if (message.kind === "error") return (
    <Sheet title="Unable to finish" dense close={close}>
      <Label muted>{message.text}</Label>
      <Action title="Dismiss" icon={X} primary onPress={close} />
    </Sheet>
  );
  return (
    <Animated.View pointerEvents={message.undo?"auto":"none"} style={[styles.toast, { top: top + 12, backgroundColor: c.ink, opacity,
      transform: [{ translateY: opacity.interpolate({ inputRange: [0, 1], outputRange: [-6, 0] }) }] }]}>
      <CircleCheck size={19} color={c.card} />
      <Text accessibilityLiveRegion="polite" style={{ fontFamily: fonts.medium, fontSize: typeSize(13), color: c.card, flexShrink: 1 }}>
        {message.text}
      </Text>
      {message.undo && <ButtonSurface accessibilityLabel="Undo" onPress={()=>{close();message.undo?.().catch(report)}}
        style={{flexDirection:"row",alignItems:"center",gap:5,padding:6}}>
        <Undo2 color={c.card} size={16}/><Text style={{color:c.card,fontFamily:fonts.bold}}>Undo</Text>
      </ButtonSurface>}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  toast: { position: "absolute", alignSelf: "center", maxWidth: "92%", flexDirection: "row", alignItems: "center",
    borderRadius: 18, gap: 8, paddingHorizontal: 16, paddingVertical: 12, elevation: 9 },
});
