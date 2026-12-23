import React, { useLayoutEffect } from "react";
import { View } from "react-native";
import { useRoute } from "@react-navigation/native";
import { SafeAreaView } from "react-native-safe-area-context";
import { create } from "zustand";
import { BrandHeader, headerHeight } from "./BrandTitle";
import { useColors } from "./ui";

type Actions = React.ComponentProps<typeof BrandHeader> & { hidden?: boolean };
// Keep inactive routes' actions available for the first frame of a back gesture.
const useActions = create<Record<string, Actions>>(() => ({}));

export function ScreenHeader(props: Actions) {
  const { key } = useRoute();
  useLayoutEffect(() => {
    useActions.setState({ [key]: props });
  }, [key, props]);
  useLayoutEffect(() => () => {
    useActions.setState(state => {
      const next = { ...state };
      delete next[key];
      return next;
    }, true);
  }, [key]);
  return props.hidden ? null : <View style={{ height: headerHeight }} />;
}

export function WorkspaceHeader({ routeKey }: { routeKey: string }) {
  const actions = useActions(state => state[routeKey]);
  const colors = useColors();
  if (actions?.hidden) return null;
  return (
    <SafeAreaView edges={["top", "left", "right"]}
      style={{ position: "absolute", top: 0, left: 0, right: 0, backgroundColor: colors.bg }}>
      <BrandHeader {...actions} />
    </SafeAreaView>
  );
}
