import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  View,
  useWindowDimensions,
} from "react-native";
import {
  ChevronLeft,
  ChevronRight,
  Maximize,
  RotateCcw,
} from "lucide-react-native";
import { nativeMedia } from "../media/native";
import { Action, Label, layout, report, useColors } from "../ui";

export function PdfPreview({ uri }: { uri?: string }) {
  const c = useColors();
  const { height } = useWindowDimensions();
  const [index, setIndex] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [page, setPage] = useState<{ uri: string; count: number }>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    setPage(undefined);
    setFailed(false);
    if (!uri || !nativeMedia?.pdfPage) {
      setFailed(true);
      return;
    }
    nativeMedia
      .pdfPage(uri, index)
      .then((result) => {
        if (active) setPage(result);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [uri, index, attempt]);

  return (
    <View
      style={{
        borderWidth: 1,
        borderColor: c.line,
        borderRadius: 14,
        overflow: "hidden",
        backgroundColor: c.card,
      }}
    >
      <View
        style={{
          height: Math.max(180, height * 0.49),
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {page ? (
          <Image
            source={{ uri: page.uri }}
            resizeMode="contain"
            accessibilityLabel={`PDF page ${index + 1}`}
            style={{ width: "100%", height: "100%", backgroundColor: "white" }}
          />
        ) : failed ? (
          <>
            <Label muted>Unable to display this page.</Label>
            {uri && (
              <Action
                icon={RotateCcw}
                title="Retry"
                onPress={() => setAttempt((n) => n + 1)}
              />
            )}
          </>
        ) : (
          <ActivityIndicator
            accessibilityLabel="Loading PDF page"
            color={c.accent}
          />
        )}
      </View>
      <View
        style={[
          layout.row,
          { paddingHorizontal: 6, borderTopWidth: 1, borderColor: c.line },
        ]}
      >
        <Action
          plain
          iconOnly
          icon={ChevronLeft}
          title="Previous page"
          disabled={!index}
          onPress={() => setIndex((n) => Math.max(0, n - 1))}
        />
        <View style={{ flex: 1 }}>
          <Label center size={13}>
            {page ? `Page ${index + 1} of ${page.count}` : `Page ${index + 1}`}
          </Label>
        </View>
        <Action
          plain
          iconOnly
          icon={ChevronRight}
          title="Next page"
          disabled={!page || index + 1 >= page.count}
          onPress={() => page && setIndex(Math.min(index + 1, page.count - 1))}
        />
        <Action
          plain
          iconOnly
          icon={Maximize}
          title="Open full-screen PDF"
          disabled={!uri}
          onPress={() => uri && nativeMedia?.openDocument(uri).catch(report)}
        />
      </View>
    </View>
  );
}
