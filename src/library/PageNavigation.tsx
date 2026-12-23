import {BrandMark} from "../BrandMark";
import { RotateCcw, ChevronLeft, ChevronRight } from "lucide-react-native";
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
    <View style={[layout.row, { flexWrap: "wrap" }]}>
      {page.error ? (
        <View style={[layout.row, { width: "100%", paddingVertical: 10 }]}>
          <BrandMark size={32}/>
          <View style={{ flex: 1 }}>
            <Label muted>{page.error}</Label>
          </View>
          <Action small icon={RotateCcw} title="Retry" onPress={page.refresh} />
        </View>
      ) : null}
      {page.previous && (
        <Action small icon={ChevronLeft} title="Previous page" onPress={page.previous} />
      )}
      {page.next && <Action small icon={ChevronRight} iconPosition="end" title="Next page" onPress={page.next} />}
    </View>
  );
}
