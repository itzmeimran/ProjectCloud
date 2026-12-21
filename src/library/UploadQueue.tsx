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
  ArrowUpDown, Play, X, FolderOpen, FileText, RotateCcw, FilePlus2,
  Upload,
  Clock,
  WifiOff,
  Check,
  ChevronRight,
  ChevronDown,
  Folder,
  Pause,
  AlertCircle,
} from "lucide-react-native";
import { observeUploadProgress, type UploadProgress } from "../services/libraryQueue";
import { networkWaitLabels, useWorkspace, workspace, type Transfer } from "../services/workspace";
import { ButtonSurface, Label, Action, Row, layout, fonts, Sheet, report, useColors } from "../ui";
import { chooseDocuments } from "./chooseDocuments";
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
function timeLeft(remainingBytes: number, bytesPerSecond: number) {
  const estimate = remainingBytes / bytesPerSecond;
  if (bytesPerSecond <= 0 || !Number.isFinite(estimate) || estimate <= 0) return "0s left";
  const seconds = Math.ceil(estimate);
  const units = [
    [86400, "d"],
    [3600, "h"],
    [60, "m"],
    [1, "s"],
  ] as const;
  for (const [index, [size, suffix]] of units.entries()) {
    if (seconds < size) continue;
    const whole = Math.floor(seconds / size);
    const next = units[index + 1];
    const remainder = next ? Math.floor((seconds % size) / next[0]) : 0;
    return `${whole}${suffix}${next && remainder ? ` ${remainder}${next[1]}` : ""} left`;
  }
  return "0s left";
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
    speed: running.reduce((n, j) => {
      const rate = j.speed ?? 0;
      return !j.waitingFor && !j.verifying && Number.isFinite(rate) && rate > 0 ? n + rate : n;
    }, 0),
    remaining: running.reduce((n, j) => n + (j.verifying ? 0 : Math.max(0, j.file.size - sent(j))), 0),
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
      duration: 180,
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
  jobs: snapshots,
  detail,
  reduce,
  single,
}: {
  jobs: Transfer[];
  detail?: string;
  reduce: boolean;
  single?: boolean;
}) {
  const account = useWorkspace(state => state.mediaAccount);
  const [samples, setSamples] = useState<Record<string, UploadProgress & { receivedAt: number }>>({});
  useEffect(() => {
    const activeIds = new Set(snapshots.filter(job =>
      job.direction === "Upload" && job.status === "Running" && !job.verifying
    ).map(job => job.id));
    if (!account || !activeIds.size) return;
    return observeUploadProgress(sample => {
      if (sample.account === account && activeIds.has(sample.id)) {
        setSamples(previous => ({ ...previous, [sample.id]: { ...sample, receivedAt: Date.now() } }));
      }
    });
  }, [account, snapshots]);
  const jobs = snapshots.map(job => {
    const sample = samples[job.id];
    if (!sample || (!sample.verifying && Date.now() - sample.receivedAt > 3000) || sample.account !== account || job.direction !== "Upload" ||
        job.status !== "Running" || job.verifying || (job.waitingFor && job.waitingFor !== "queue") ||
        sample.generation !== (job.generation ?? 1)) return job;
    return { ...job, waitingFor: undefined, verifying: sample.verifying, file: { ...job.file, size: sample.total },
      transferredBytes: sample.done, speed: sample.speed,
      progress: sample.total ? Math.floor(100 * sample.done / sample.total) : 0 };
  });
  const c = useColors(),
    { total, done, status, speed, percent, remaining } = aggregate(jobs);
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
  const reason = running[0]?.waitingFor;
  const waiting = active && reason && running.every(job => job.waitingFor)
    ? running.every(job => job.waitingFor === reason) ? networkWaitLabels[reason] : "Waiting for transfer conditions"
    : undefined;
  const verifying = active && running.every(job => job.verifying);
  const transferring = active && !verifying && !waiting;
  const waitingForConnection = waiting && running.some(job => job.waitingFor === "network" || job.waitingFor === "wifi");
  const WaitIcon = reason === "queue" ? Clock : WifiOff;
  const Icon = verifying
    ? Check
    : waiting
    ? WaitIcon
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
      <Meter active={transferring} percent={total > 0 ? Math.min(100, (100 * done) / total) : pct} color={color} reduce={reduce} />
      {waiting && !verifying && !detail && (
        <View style={[layout.row, { gap: 6 }]}>
          <WaitIcon size={14} color={color} />
          <Label muted size={12}>{waiting}</Label>
        </View>
      )}
      {(verifying || transferring || waitingForConnection) && (
        <View style={{ alignItems: "flex-end" }}>
          <Label muted size={12}>
            {verifying
              ? "Verifying in the background. Files appear when ready."
              : `${bytes(Math.round(speed))}/s · ${timeLeft(remaining, speed)}`}
          </Label>
        </View>
      )}
    </View>
  );
}
const tabs = ["Active", "Uploaded", "Downloaded", "Failed"] as const;
function tabFor(job: Transfer) {
  if (job.direction === "Upload" && (job.status === "Complete" || (job.status === "Running" && job.verifying))) return "Uploaded";
  if (job.status === "Complete") return "Downloaded";
  if (job.status === "Failed" || job.status === "Cancelled") return "Failed";
  return "Active";
}

export function UploadQueue({ open }: { open: (f: Entry, localOnly?: boolean) => void }) {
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
  const [tab, setTab] = useState<(typeof tabs)[number]>("Active");
  const visible = jobs.filter(job => tabFor(job) === tab);
  const groups = new Map<string, Transfer[]>();
  for (const j of visible) {
    const id = j.group?.id ?? j.id;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id)!.push(j);
  }
  const uploads = jobs.filter(
    (j) => j.direction === "Upload" && j.file.kind !== "folder",
  );
  const activeUploads = uploads.filter(job => tabFor(job) === "Active");
  const sessions = new Set(activeUploads.map(job => job.session).filter(Boolean));
  const sessionUploads = uploads.filter(job => activeUploads.includes(job) ||
    (job.session && sessions.has(job.session)));
  function item(j: Transfer) {
    const libraryFile = files.find(file => file.id === j.file.id);
    const sent = j.direction === "Upload" && j.status === "Running" && j.verifying;
    const localSource = j.direction === "Upload" && /^(content|file):\/\//.test(j.file.uri ?? "");
    const f = libraryFile ?? (localSource || j.direction === "Download" ? j.file : undefined);
    return (
      <View style={{ gap: 10, paddingBottom: 10 }}>
        <Label strong>{j.file.name}</Label>
        {tab === "Active" ? <Progress
          jobs={[j]}
          single
          reduce={reduce}
          detail={
            files.find((f) => f.id === j.file.parent)?.name ??
            j.group?.name ??
            "All files"
          }
        /> : <Label muted>{j.status === "Running" && j.verifying ? "Uploaded \u00B7 Verifying" : j.status === "Complete" ? (j.direction === "Upload" ? "Uploaded \u00B7 Verified" : "Downloaded") : j.status}</Label>}
        {j.status === "Failed" && <Label muted>{j.error}</Label>}
        <View
          style={[
            layout.row,
            { flexWrap: "wrap", gap: 2, marginLeft: j.status === "Complete" ? -10 : 0 },
          ]}
        >
          {((j.status === "Running" && !j.verifying) || j.status === "Paused") && (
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
          {!(j.status === "Running" && j.verifying) && ["Running", "Paused", "Failed"].includes(j.status) && (
            <Action small plain icon={X} title="Cancel"
              onPress={() => workspace.cancel(j.id).catch(report)}
            />
          )}
          {(j.status === "Complete" || (sent && localSource)) && f && !f.trashed && !f.deletionPending && (
            <Action
              small
              plain
              icon={f.kind === "folder" ? FolderOpen : FileText}
              title={f.kind === "folder" ? "Open folder" : "Open file"}
              onPress={() => open(sent && localSource ? { ...f, uri: j.file.uri } : f, !!sent)}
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
      <View style={layout.row}>
        <ArrowUpDown size={24} color={c.ink} />
        <Label size={28} strong>
          Transfer
        </Label>
      </View>
      <ScrollView
        horizontal
        style={{ flexGrow: 0 }}
        contentContainerStyle={[layout.row, { flexGrow: 1, gap: 4 }]}
      >
        {tabs.map((value) => (
          <ButtonSurface
            key={value}
            accessibilityLabel={value}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === value }}
            onPress={() => setTab(value)}
            style={{
              flexGrow: 1,
              minHeight: 44,
              paddingHorizontal: 3,
              justifyContent: "center",
              borderBottomWidth: 2,
              borderColor: tab === value ? c.accent : c.line,
            }}
          >
            <Label size={12} lines={1} center strong={tab === value}>
              {value}
            </Label>
          </ButtonSurface>
        ))}
      </ScrollView>
      {!visible.length && (
        <View
          style={[card, { alignItems: "center", paddingVertical: 33, gap: 6 }]}
        >
          <ArrowUpDown size={28} color={c.accent} />
          <Label strong>No {tab.toLowerCase()} transfers</Label>

        </View>
      )}
      {tab === "Active" && !!activeUploads.length && (
        <View style={card}>
          <Label strong>Overall progress</Label>
          <Progress jobs={sessionUploads} reduce={reduce} />
        </View>
      )}
      {Array.from(groups)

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
              {tab === "Uploaded" && children.some(j => j.verifying && j.status === "Running") && <Label muted>Verifying</Label>}
              {tab === "Active" && <Progress
                jobs={children.length ? children : rows}
                reduce={reduce}
                detail={
                  children.filter((j) => j.status === "Complete" || j.verifying).length +
                  " of " +
                  children.length +
                  " files sent"
                }
              />}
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
          <Import cancel={() => choose([])} entries={pending} parent={null} finish={() => { choose([]); setTab("Active"); }} />
        </Sheet>
      )}
    </ScrollView>
  );
}
