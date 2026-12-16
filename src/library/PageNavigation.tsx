import React from "react";
import { View } from "react-native";
import { Action, Label, layout } from "../ui";
export function PageNavigation({
  page,
}: {
  page: {
    next?: () => void;
    previous?: () => void;
    error: string;
    refresh: () => void;
  };
}) {
  return (
    <View style={layout.row}>
      {page.error ? (
        <>
          <Label muted>{page.error}</Label>
          <Action small title="Retry" onPress={page.refresh} />
        </>
      ) : null}
      {page.previous && (
        <Action small title="Previous page" onPress={page.previous} />
      )}
      {page.next && <Action small title="Next page" onPress={page.next} />}
    </View>
  );
}
