import React from "react";
import { PanResponder, View } from "react-native";
import { ArrowUpToLine } from "lucide-react-native";
import { Action, Label, layout } from "../ui";
export function PriorityHandle({
  disabled,
  priority,
  promote,
}: {
  disabled: boolean;
  priority: boolean;
  promote: () => void;
}) {
  const responder = PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) =>
      !disabled && !priority && g.dy < -7 && Math.abs(g.dy) > Math.abs(g.dx),
    onPanResponderRelease: (_, g) => {
      if (g.dy < -36) promote();
    },
  });
  return (
    <View style={layout.row}>
      <Action
        small
        outline
        icon={ArrowUpToLine}
        title={priority ? "Prioritized" : "Upload next"}
        disabled={disabled || priority}
        onPress={promote}
      />
      {!priority && (
        <View {...responder.panHandlers} style={{ padding: 12 }}>
          <Label size={12} muted>
            ↑ Drag up
          </Label>
        </View>
      )}
    </View>
  );
}
