import React, { useEffect, useState } from "react";
import {
  View,
  ScrollView,
  Text,
  Animated,
  Easing,
  Platform,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useIsFocused } from "@react-navigation/native";
import {
  Play, X, FolderOpen, FileText, RotateCcw, FilePlus2,
  Upload,
  WifiOff,
  Check,
  ChevronRight,
  ChevronDown,
  Folder,
  Pause,
  AlertCircle,
} from "lucide-react-native";
import { networkWaitLabels, useWorkspace, workspace, type Transfer } from "../services/workspace";
import { ButtonSurface, Label, Action, layout, fonts, Sheet, report, useColors } from "../ui";
import { chooseDocuments } from "./Controls";
import { Import } from "./Import";
import { type Entry } from "./model";
import { useReducedMotion } from "./StorageRain";

function bytes(n: number) {
  let value = n,
    i = 0;
  while (value >= 1000 && i < 4) {
    value /= 1000;
    i++;
  }
  return (
    value.toLocaleString("en-US", { maximumFractionDigits: i ? 2 : 0 }) +
    " " +
    ["B", "KB", "MB", "GB", "TB"][i]
  );
}
function sent(j: Transfer) {
  return j.transferredBytes ?? Math.floor((j.file.size * j.progress) / 100);
}
function aggregate(jobs: Transfer[]) {
  const included = jobs.filter((j) => j.status !== "Cancelled");
  const total = included.reduce((n, j) => n + j.file.size, 0),
    done = included.reduce((n, j) => n + sent(j), 0);
  const running = included.filter((j) => j.status === "Running");
  const status = !included.length
    ? "Cancelled"
    : running.length
      ? "Running"
      : included.some((j) => j.status === "Cancelling")
        ? "Cancelling"
      : included.some((j) => j.status === "Paused")
        ? "Paused"
        : included.some((j) => j.status === "Failed")
          ? "Failed"
          : "Complete";
  return {
    total,
    done,
    status,
    percent:
      status === "Complete"
        ? 100
        : total
          ? Math.floor((done * 100) / total)
          : 0,
    speed: running.reduce((n, j) => n + (j.speed ?? 0), 0),
  };
}
function Meter({
  percent,
  active,
  color,
  reduce,
}: {
  percent: number;
  active: boolean;
  color: string;
  reduce: boolean;
}) {
  const c = useColors(),
    focused = useIsFocused();
  const [progress] = useState(() => new Animated.Value(percent)),
    [sweep] = useState(() => new Animated.Value(0)),
    [width, measure] = useState(0);
  const animate = active && !reduce && focused;
  useEffect(() => {
    if (reduce || (!active && percent !== 100)) {
      progress.setValue(percent);
      return;
    }
    const motion = Animated.timing(progress, {
      duration: 320,
      toValue: percent,
      easing: Easing.linear,
      useNativeDriver: false,
      isInteraction: false,
    });
    motion.start();
    return () => motion.stop();
  }, [percent, progress, reduce, active]);
  useEffect(() => {
    if (!animate) return;
    sweep.setValue(0);
    const loop = Animated.loop(
      Animated.timing(sweep, {
        toValue: 1,
        duration: 1400,
        easing: Easing.bezier(0.42, 0, 0.58, 1),
        useNativeDriver: Platform.OS !== "web",
        isInteraction: false,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [animate, sweep]);
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, now: percent, max: 100 }}
      onLayout={(e) => measure(e.nativeEvent.layout.width)}
      style={{
        height: 6,
        borderRadius: 8,
        overflow: "hidden",
        backgroundColor: c.line,
      }}
    >
      <Animated.View
        style={{
          height: 6,
          width: progress.interpolate({
            inputRange: [0, 100],
            outputRange: ["0%", "100%"],
          }),
          borderRadius: 8,
          backgroundColor: color,
          overflow: "hidden",
        }}
      >
        {animate && (
          <Animated.View
            testID="upload-sweep"
            style={{
              height: 6,
              transform: [
                {
                  translateX: sweep.interpolate({
                    inputRange: [0, 1],
                    outputRange: [
                      (-width * percent) / 100,
                      (width * percent) / 100,
                    ],
                  }),
                },
              ],
            }}
          >
            <LinearGradient
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              colors={[
                "#c7f1ff00",
                "rgba(199,241,255,.32)",
                "rgba(243,253,255,.88)",
                "#f3fdff00",
              ]}
              locations={[0.2, 0.52, 0.72, 0.86]}
              style={{ flex: 1 }}
            />
          </Animated.View>
        )}
      </Animated.View>
    </View>
  );
}
function Progress({
  jobs,
  detail,
  reduce,
  single,
}: {
  jobs: Transfer[];
  detail?: string;
  reduce: boolean;
  single?: boolean;
}) {
  const c = useColors(),
    { total, done, status, speed, percent } = aggregate(jobs);
  const active = status === "Running",
    dark = c.card !== "#ffffff",
    label =
      single && jobs[0].direction === "Download" ? "downloaded" : "uploaded";
  const color =
    status === "Complete"
      ? dark
        ? "#74dcb7"
        : "#06764f"
      : active
        ? dark
          ? "#7dd3fc"
          : "#066990"
        : status === "Paused"
          ? "#a47213"
          : c.danger;
  const pct = single ? jobs[0].progress : percent;
  const running = jobs.filter((job) => job.status === "Running");
  const waiting =
    active && running.every((job) => job.waitingFor)
      ? running.every((job) => job.waitingFor === "wifi")
        ? networkWaitLabels.wifi
        : networkWaitLabels.network
      : undefined;
  const verifying = active && running.every((job) => job.verifying);
  const transferring = active && !verifying && !waiting;
  const Icon = verifying
    ? Check
    : waiting
    ? WifiOff
    : active
      ? Upload
      : status === "Complete"
        ? Check
        : status === "Paused"
          ? Pause
          : AlertCircle;
  const activity = label === "uploaded" ? "Uploading" : "Downloading";
  return (
    <View style={{ gap: 6 }}>
      {detail && (
        <View style={[layout.row, { gap: 6 }]}>
          <Icon size={14} color={color} />
          <Text style={{ flexShrink: 1, fontSize: 12, fontFamily: fonts.bold, color }}>
            {verifying ? "Upload sent" : waiting ?? (active ? activity : status)}
          </Text>
          <View style={{ flex: 1 }}>
            <Label muted size={11} lines={1}>
              {detail}
            </Label>
          </View>
        </View>
      )}
      <View style={[layout.row, { gap: 6 }]}>
        <View style={{ flex: 1 }}>
          <Label muted size={12}>
            {bytes(single ? sent(jobs[0]) : done)} of{" "}
            {bytes(single ? jobs[0].file.size : total)} {label}
          </Label>
        </View>
        <Label strong size={12}>
          {pct}%
        </Label>
      </View>
      <Meter active={transferring} percent={pct} color={color} reduce={reduce} />
      {waiting && !verifying && !detail && (
        <View style={[layout.row, { gap: 6 }]}>
          <WifiOff size={14} color={color} />
          <Label muted size={12}>{waiting}</Label>
        </View>
      )}
      {(verifying || transferring) && (
        <View style={{ alignItems: "flex-end" }}>
          <Label muted size={12}>
            {verifying
              ? "Verifying in the background. Files appear when ready."
              : speed
                ? bytes(Math.round(speed)) + "/s · " + Math.ceil((total - done) / speed) + "s left"
                : "0 B/s"}
          </Label>
        </View>
      )}
    </View>
  );
}
export function UploadQueue({ open }: { open: (f: Entry) => void }) {
  const c = useColors(),
    jobs = useWorkspace((s) => s.jobs),
    files = useWorkspace((s) => s.files),
    reduce = useReducedMotion();
  const [expanded, set] = useState<string[]>([]),
    [pending, choose] = useState<Entry[]>([]);
  const card = {
    padding: 16,
    gap: 10,
    backgroundColor: c.card,
    borderColor: c.line,
    borderRadius: 14,
    borderWidth: 1,
  };
  const groups = new Map<string, Transfer[]>();
  for (const j of jobs) {
    const id = j.group?.id ?? j.id;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id)!.push(j);
  }
  const uploads = jobs.filter(
    (j) => j.direction === "Upload" && j.file.kind !== "folder",
  );
  function item(j: Transfer) {
    const f = files.find((f) => f.id === j.file.id) ??
      (j.direction === "Download" ? j.file : undefined);
    return (
      <View style={{ gap: 10, paddingBottom: 10 }}>
        <Label strong>{j.file.name}</Label>
        <Progress
          jobs={[j]}
          single
          reduce={reduce}
          detail={
            files.find((f) => f.id === j.file.parent)?.name ??
            j.group?.name ??
            "All files"
          }
        />
        {j.status === "Failed" && <Label muted>{j.error}</Label>}
        <View
          style={[
            layout.row,
            { flexWrap: "wrap", gap: 2, marginLeft: j.status === "Complete" ? -10 : 0 },
          ]}
        >
          {(j.status === "Running" || j.status === "Paused") && (
            <>
              <Action
                small
                outline
                icon={j.status === "Running" ? Pause : Play}
                title={j.status === "Running" ? "Pause" : "Resume"}
                onPress={() => workspace.control(j.id, j.status === "Running" ? "pause" : "resume").catch(report)}
              />
            </>
          )}
          {["Running", "Paused", "Failed"].includes(j.status) && (
            <Action small plain icon={X} title="Cancel"
              onPress={() => workspace.cancel(j.id).catch(report)}
            />
          )}
          {j.status === "Complete" && f && !f.trashed && (
            <Action
              small
              plain
              icon={f.kind === "folder" ? FolderOpen : FileText}
              title={f.kind === "folder" ? "Open folder" : "Open file"}
              onPress={() => open(f)}
            />
          )}
          {j.status === "Failed" && (
            <Action
              small
              plain
              icon={RotateCcw}
              title="Retry"
              onPress={() =>
                workspace.control(j.id, "retry").catch(report)
              }
            />
          )}
        </View>
      </View>
    );
  }
  return (
    <ScrollView
      contentContainerStyle={{
        paddingHorizontal: 22,
        paddingVertical: 12,
        gap: 12,
      }}
    >
      <View style={{ marginBottom: 4 }}>
        <Label size={28} strong>
          Upload queue
        </Label>
      </View>
      {!jobs.length && (
        <View
          style={[card, { alignItems: "center", paddingVertical: 33, gap: 6 }]}
        >
          <Upload size={28} color={c.accent} />
          <Label strong>Upload queue is empty</Label>
          <Label muted size={14}>
            Choose files to start your first upload.
          </Label>
        </View>
      )}
      {!!uploads.length && (
        <View style={card}>
          <Label strong>Overall progress</Label>
          <Progress jobs={uploads} reduce={reduce} />
        </View>
      )}
      {Array.from(groups)
        .reverse()
        .map(([id, rows]) => {
          const folder = rows[0].group;
          if (!folder)
            return (
              <View key={id} style={card}>
                {item(rows[0])}
              </View>
            );
          const children = rows.filter((j) => j.file.kind !== "folder"),
            show = expanded.includes(id),
            Chevron = show ? ChevronDown : ChevronRight;
          return (
            <View key={id} style={card}>
              <ButtonSurface
                accessibilityRole="button"
                accessibilityState={{ expanded: show }}
                onPress={() =>
                  set(
                    show ? expanded.filter((x) => x !== id) : [...expanded, id],
                  )
                }
                style={[layout.row, { minHeight: 44, gap: 8 }]}
              >
                <Folder size={18} color={c.ink} />
                <View style={{ flex: 1 }}>
                  <Label strong>{folder.name}</Label>
                </View>
                <Chevron size={16} color={c.muted} />
              </ButtonSurface>
              <Progress
                jobs={children.length ? children : rows}
                reduce={reduce}
                detail={
                  children.filter((j) => j.status === "Complete").length +
                  " of " +
                  children.length +
                  " files uploaded"
                }
              />
              {show &&
                children.map((j) => (
                  <View
                    key={j.id}
                    style={{
                      borderTopWidth: 1,
                      borderColor: c.line,
                      paddingTop: 14,
                      paddingBottom: 3,
                    }}
                  >
                    {item(j)}
                  </View>
                ))}
            </View>
          );
        })}
      <Action
        outline
        icon={FilePlus2}
        title={jobs.length ? "Add files" : "Choose files"}
        onPress={() =>
          chooseDocuments()
            .then((entries) => choose(entries ?? []))
            .catch(report)
        }
      />
      {!!pending.length && (
        <Sheet title="Upload destination" close={() => choose([])}>
          <Import entries={pending} parent={null} finish={() => choose([])} />
        </Sheet>
      )}
    </ScrollView>
  );
}
