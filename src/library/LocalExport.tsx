import React, { useState } from "react";
import { Platform, View } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";
import {
  Crop,
  Download,
  Scissors,
  FileArchive,
  Contrast,
  Sun,
} from "lucide-react-native";
import { Action, Field, Label, layout, MenuItem, notify, report } from "../ui";
import { useWorkspace } from "../services/workspace";
import type { Entry } from "./model";

const engine = requireOptionalNativeModule<{
  exportLocal?(
    account: string,
    id: string,
    mode: string,
    a: number,
    b: number,
  ): Promise<void>;
}>("CloudStorage");
export function LocalExport({ file, done }: { file: Entry; done: () => void }) {
  const account = useWorkspace((s) => s.mediaAccount);
  const job = useWorkspace((s) =>
    s.jobs.find((j) => j.status === "Complete" && j.file.id === file.id),
  );
  const [open, show] = useState(false),
    [square, crop] = useState(false),
    [busy, wait] = useState(false);
  const [light, adjust] = useState(1),
    [color, tint] = useState(1);
  const [start, from] = useState("0"),
    [end, to] = useState("");
  const video = file.kind === "video",
    zip = /\.zip$/i.test(file.name);
  if (
    !account ||
    !job ||
    file.shared ||
    file.owner !== account ||
    Platform.OS !== "android" ||
    Number(Platform.Version) < 29 ||
    !engine?.exportLocal ||
    (!video && !zip && file.kind !== "image")
  )
    return null;
  const valid =
    !video ||
    (!!start.trim() &&
      Number(start) >= 0 &&
      Number(end) > Number(start) &&
      Number(end) < 86400);
  return (
    <View style={{ gap: 8 }}>
      <MenuItem
        expanded={open}
        title={zip ? "Extract ZIP" : video ? "Trim video" : "Edit photo"}
        icon={zip ? FileArchive : video ? Scissors : Crop}
        onPress={() => show(!open)}
      />
      {open && (
        <>
          {video ? (
            <>
              <Field
                hint="Start in seconds"
                value={start}
                onChangeText={from}
              />
              <Field hint="End in seconds" value={end} onChangeText={to} />
              <Label muted size={12}>
                Starts at the next keyframe. Choose a range containing at least
                one keyframe.
              </Label>
            </>
          ) : zip ? (
            <Label muted size={12}>
              Up to 250 entries and 512 MB uncompressed.
            </Label>
          ) : (
            <>
              <View style={[layout.row, { flexWrap: "wrap", gap: 6 }]}>
                <Action
                  small
                  outline
                  icon={Crop}
                  title={square ? "Center square" : "Full frame"}
                  onPress={() => crop(!square)}
                />
                {[
                  [0, "Mono"],
                  [1, "Natural"],
                  [1.4, "Vivid"],
                ].map(([value, title]) => (
                  <Action
                    key={title}
                    small
                    icon={Contrast}
                    primary={color === value}
                    title={String(title)}
                    onPress={() => tint(Number(value))}
                  />
                ))}
                {[0.8, 1, 1.2].map((n) => (
                  <Action
                    key={n}
                    small
                    icon={Sun}
                    primary={light === n}
                    title={n * 100 + "%"}
                    onPress={() => adjust(n)}
                  />
                ))}
              </View>
              <Label muted size={12}>
                JPEG copy up to 3072 pixels. Brightness is shown as a
                percentage.
              </Label>
            </>
          )}
          <Action
            primary
            disabled={!valid || busy}
            icon={Download}
            title={busy ? "Saving…" : "Save to public Downloads"}
            onPress={async () => {
              if (busy) return;
              wait(true);
              try {
                await engine.exportLocal!(
                  account,
                  job.id,
                  zip
                    ? "extract"
                    : video
                      ? "trim"
                      : square
                        ? "square"
                        : "image",
                  video ? Number(start) : light,
                  video ? Number(end) : color,
                );
                done();
                notify("Saved to Downloads/ProjectCloud");
              } catch (e) {
                report(e);
              } finally {
                wait(false);
              }
            }}
          />
        </>
      )}
    </View>
  );
}
