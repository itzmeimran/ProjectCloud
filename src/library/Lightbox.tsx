import { toggleFavorites } from "./favoriteSelection";
import { restrictExport } from "../services/shareTools";
import { MediaOverlay, MediaVisibility } from "../media/MediaChrome";
import { useConfirmation } from "../ConfirmationSheet";
import { supportsCloudPreview } from "../media/useRemoteOriginal";
import { GalleryThumbnail } from "../media/GalleryThumbnail";
import { ImageStage, PhotoProgress } from "../media/ImageStage";
import { MediaSlide } from "../media/MediaPager";
import { manage } from "../services/library";
import React, { useState } from "react";
import { View, Text } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  RotateCcw, Info,
  Download,
  Share2,
  Trash2,
  Heart,
} from "lucide-react-native";
import { type Entry } from "./model";
import { picture } from "./media";
import { workspace, useWorkspace } from "../services/workspace";
import { ButtonSurface, Action, notify, report, layout } from "../ui";
import { Controls } from "./Controls";
import type { Props } from "../routes";
export function Lightbox({
  file,
  photos,
  navigation,
  sourceFailed,
  waiting,
  retrySource,
  dismiss,
  menu,
  open,
}: {
  file: Entry;
  photos: Entry[];
  navigation: Props<"Preview">["navigation"];
  sourceFailed: boolean;
  waiting: boolean;
  retrySource: () => void;
  dismiss: () => void;
  menu: "share" | "actions" | "info" | null;
  open: (value: "share" | "actions" | null) => void;
}) {
  const { confirm, confirmation } = useConfirmation();
  const account = useWorkspace((s) => s.mediaAccount);
  const [, setVisible] = React.useContext(MediaVisibility);
  const [rotation, setRotation] = useState({ id: file.id, turns: 0 });
  const turns = rotation.id === file.id ? rotation.turns : 0;
  const toggle = () => setVisible((v) => !v);
  const insets = useSafeAreaInsets();
  if (waiting) {
    return (
      <View style={{ flex: 1, backgroundColor: "#090a0c" }}>
        <MediaSlide loading>
          <View style={{ flex: 1, justifyContent: "center" }}><PhotoProgress /></View>
        </MediaSlide>
      </View>
    );
  }
  const source = picture(file);
  const cloudPhoto = !!file.owner && !file.trashed && !file.deletionPending;
  const index = photos.findIndex((p) => p.id === file.id);
  function queue() {
    navigation.navigate("Utility", { page: "Transfers" });
  }
  const ids = [file.id];
  return (
    <View style={{ flex: 1, backgroundColor: "#090a0c" }}>
      <MediaSlide loading={!source && cloudPhoto && supportsCloudPreview && !sourceFailed && file.shared === "with"}>
        {source ? (
          <ImageStage
            key={JSON.stringify([file.id, source, 0])}
            source={source}
            turns={turns}
            placeholder={account && file.owner && (
              <GalleryThumbnail owner={account} file={photos[index] ?? file} edge={512} square contain icon={null} />
            )}
            name={file.name}
            toggle={toggle}
            dismiss={dismiss}
            retrySource={file.uri?.includes(".privateMedia/") ? retrySource : undefined}
          />
        ) : (
          <ButtonSurface
            style={{ flex: 1, justifyContent: "center" }}
            onPress={toggle}
            accessibilityLabel="Toggle photo controls"
          >
            {cloudPhoto && supportsCloudPreview && account && !sourceFailed ? (
              <>
                <GalleryThumbnail owner={account} file={file} edge={512} square contain icon={null} />
                <View style={{ position: "absolute", alignSelf: "center" }}><PhotoProgress /></View>
              </>
            ) : (
              <View style={{ alignItems: "center", gap: 12, paddingHorizontal: 20 }}>
                <Text style={{ color: "white", textAlign: "center" }}>
                  {cloudPhoto && !supportsCloudPreview
                    ? "Open this cloud photo in the ProjectCloud Android app."
                    : "Could not load this image."}
                </Text>
                {sourceFailed && <Action overlay icon={RotateCcw} title="Retry" onPress={retrySource} />}
              </View>
            )}
          </ButtonSurface>
        )}
      </MediaSlide>
      <MediaOverlay>
        <View
          style={{
            position: "absolute",
            bottom: 0,
            left: 0,
            right: 0,
            paddingBottom: insets.bottom,
            height: insets.bottom + (file.previewOnly ? 0 : 56),
            justifyContent: "center",
            backgroundColor: "rgba(10,12,16,0.78)",
          }}
        >
          {!file.previewOnly && <View
            style={[
              layout.row,
              { justifyContent: "space-around", paddingBottom: 4 },
            ]}
          >
            {!file.singleViewConfirmed && !file.passwordRevision && !restrictExport(file.shareOptions) && <Action
              overlay
              plain
              iconOnly
              title="Download"
              icon={Download}
              onPress={() =>
                workspace
                  .transfer("Download", [file])
                  .then(queue)
                  .catch(report)
              }
            />}
            <Action
              overlay
              plain
              iconOnly
              title={file.shared === "with" ? "Sharing details" : "Share"}
              icon={file.shared === "with" ? Info : Share2}
              onPress={() => open("share")}
            />
            {file.shared !== "with" && <>
            <Action
              overlay
              plain
              iconOnly
              title={file.favorite ? "Remove favorite" : "Add to favorites"}
              selected={file.favorite}
              icon={Heart}
              onPress={() =>
                toggleFavorites([file]).catch(report)
              }
            />
            <Action
              overlay
              plain
              iconOnly
              title="Move to Trash"
              icon={Trash2}
              onPress={() =>
                confirm("trash",
                  "Move to Trash?",
                  "You can restore this photo from Trash for 30 days before it is permanently deleted.",
                  () =>
                    manage({ type: "trash", ids }, [file])
                      .then(() => navigation.goBack())
                      .catch(report),
                )
              }
            />
            </>}
          </View>}
        </View>
      </MediaOverlay>
      {menu && (
        <Controls
          rotatePhoto={() => setRotation({ id: file.id, turns: turns + 1 })}
          items={[file]}
          initial={menu}
          ids={ids}
          parent={file.parent}
          close={() => open(null)}
          done={() => {
            open(null);
            if (
              useWorkspace.getState().files.find((f) => f.id === file.id)
                ?.trashed
            )
              navigation.goBack();
          }}
          transfers={queue}
          notify={notify}
        />
      )}
      {confirmation}
    </View>
  );
}
