import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  View,
  StyleSheet,
} from "react-native";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Maximize,
  RotateCcw,
} from "lucide-react-native";
import { nativeMedia } from "../media/native";
import { Action, Label, layout, report, useColors } from "../ui";

export function PdfPreview({ uri, onDownload }: { uri?: string; onDownload: () => void }) {
  const c = useColors();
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
    <View style={styles.reader}>
      <View style={[styles.page, { backgroundColor: c.bg }]}>
        {page ? (
          <Image
            source={{ uri: page.uri }}
            resizeMode="contain"
            accessibilityLabel={`PDF page ${index + 1}`}
            style={styles.image}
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
      <View style={[styles.toolbar, { borderColor: c.line }]}>
        <Action plain iconOnly icon={Download} title="Download file" onPress={onDownload} />
        <View style={styles.pageControls}>
          <Action
            plain
            iconOnly
            icon={ChevronLeft}
            title="Previous page"
            disabled={!index}
            onPress={() => setIndex((n) => Math.max(0, n - 1))}
          />
          <View style={styles.pageNumber}>
            <Label center size={13}>
              {page ? `${index + 1} / ${page.count}` : `Page ${index + 1}`}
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
        </View>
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

const styles = StyleSheet.create({
  reader: { flex: 1 },
  page: { flex: 1, alignItems: "center", justifyContent: "center", padding: 8 },
  image: { width: "100%", height: "100%" },
  toolbar: { ...layout.row, gap: 0, justifyContent: "space-between", paddingHorizontal: 8, borderTopWidth: StyleSheet.hairlineWidth },
  pageControls: { ...layout.row, flex: 1, gap: 0, justifyContent: "center" },
  pageNumber: { flexShrink: 1, minWidth: 34 },
});
