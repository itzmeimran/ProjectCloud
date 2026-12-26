import React from "react";
import { Animated, Clipboard, Easing, Share, useWindowDimensions, View } from "react-native";
import { Copy, QrCode, Share2 } from "lucide-react-native";
import { MyCode } from "./RecipientQR";
import { recipientCode } from "../services/recipientCode";
import { useMotionPreference } from "../useMotionPreference";
import { Action, Label, layout, report, themePalettes, useColors } from "../ui";
import { PaperPlane } from "./PaperPlane";

export function RecipientCard({ account, notify }: { account: string; notify: (message: string) => void }) {
  const c = useColors();
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 380;
  const code = recipientCode(account);
  const [qr, showQR] = React.useState(false);
  const reduceMotion = useMotionPreference();
  const [flight] = React.useState(() => new Animated.Value(0));
  const lift = flight.interpolate({
    inputRange: [0, 0.16, 0.28, 0.36, 0.46, 0.68, 0.88, 1],
    outputRange: [0, 0.63, 0.94, 1, 0.94, 0.45, 0.07, 0],
  });

  function shareCode() {
    if (reduceMotion === false) {
      flight.setValue(0);
      Animated.timing(flight, {
        toValue: 1,
        duration: 460,
        easing: Easing.linear,
        useNativeDriver: true,
      }).start();
    }
    Share.share({
      message: `To share files with me in ProjectCloud, choose Share on a file and enter my recipient code ${code}.`,
    }).catch(report);
  }

  return (
    <View style={{ backgroundColor: c.card, borderColor: c.line, borderWidth: 1, borderRadius: 18, padding: 14, gap: 8, overflow: "hidden" }}>
      <View style={[layout.row, { gap: 4 }]}>
        <View style={{ flexBasis: 166, flexGrow: 1, gap: 6 }}>
          <Label strong size={14}>My recipient code</Label>
          <Label muted size={12}>Give this code to anyone who wants to share files with you.</Label>
        </View>
        <Animated.View pointerEvents="none" accessible={false}
          style={{ width: 172, height: 76, flexShrink: 1, marginRight: -12, marginVertical: -10,
            transform: [
              { translateX: Animated.multiply(lift, 5) },
              { translateY: Animated.multiply(lift, -3) },
              { rotate: lift.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "-2deg"] }) },
            ] }}>
          <PaperPlane dark={c.card !== themePalettes.Light.card} />
        </Animated.View>
      </View>
      <View style={[layout.row, { backgroundColor: c.tint, borderRadius: 12, paddingLeft: 12, paddingRight: 4, gap: 0, flexWrap: "wrap" }]}>
        <View style={{ flexGrow: 1, paddingVertical: 10 }}>
          <Label strong size={compact ? 15 : 16}>{code}</Label>
        </View>
        <Action plain iconOnly icon={Copy} title="Copy recipient code" onPress={() => {
          Clipboard.setString(code);
          notify("Recipient code copied");
        }} />
        <Action plain iconOnly icon={QrCode} title="Show my QR code" onPress={() => showQR(true)} />
        {qr && <MyCode code={code} close={() => showQR(false)} />}
        <Action small plain icon={Share2} title="Share code" iconOnly={width < 416 * Math.max(1, fontScale)}
          style={compact && { paddingHorizontal: 4 }}
          onPress={shareCode} />
      </View>
    </View>
  );
}
