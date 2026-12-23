import React, { useEffect, useMemo, useState } from "react";
import {
  View,
  FlatList,
  useWindowDimensions,
  ScrollView,
  Text,
  Animated,
  Easing,
  Platform,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useIsFocused } from "@react-navigation/native";
import {
  ArrowUpDown, Ellipsis, Play, X, FolderOpen, FileText, RotateCcw, FilePlus2,
  Upload,
  Clock,
  WifiOff,
  Check,
  ChevronRight,
  ChevronDown,
  Pause,
  AlertCircle,
} from "lucide-react-native";
import { FileIcon } from "./FileIcon";
import { GalleryThumbnail } from "../media/GalleryThumbnail";
import { observeUploadProgress } from "../services/libraryQueue";
import { sent, TransferMeter } from "./transferMeter";
import { networkWaitLabels, useWorkspace, workspace, type Transfer } from "../services/workspace";
import { ButtonSurface, Label, Action, confirm, layout, fonts, typeSize, Sheet, report, useColors } from "../ui";
import { chooseDocuments } from "./chooseDocuments";
import { Import } from "./Import";
import { RecoverUploads } from "./RecoverUploads";
import { currentUploads, uploadBatches, uploadProgress, uploadTime, type BatchAction } from "./uploadProgress";
import { formatSize, type Entry } from "./model";
import { mediaColumns } from "./browseLayouts";
import { MediaRow } from "./MediaRow";
import { transferRows, transferTime } from "./transferHistory";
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
  dashboard,
  reduce,
  single,
}: {
  jobs: Transfer[];
  detail?: string;
  dashboard?: boolean;
  reduce: boolean;
  single?: boolean;
}) {
  const account = useWorkspace(state => state.mediaAccount);
  const meter = useMemo(() => new TransferMeter(account), [account]);
  const [reading, setReading] = useState<ReturnType<TransferMeter["read"]>>();
  const live = !!account && snapshots.some(job =>
    job.direction === "Upload" && job.status === "Running" && !job.verifying &&
    (!job.waitingFor || (!single && job.waitingFor === "queue")));
  useEffect(() => {
    meter.sync(snapshots);
    const publish = () => {
      const next = meter.read(performance.now(), live);
      if (next) setReading(next);
    };
    const initial = setTimeout(publish, 0);
    const interval = live ? setInterval(publish, 250) : undefined;
    return () => { clearTimeout(initial); clearInterval(interval); };
  }, [meter, snapshots, live]);
  useEffect(() => {
    if (live) return observeUploadProgress(sample => meter.sample(sample));
  }, [meter, live]);
  const jobs = reading?.jobs ?? snapshots;
  const c = useColors(),
    { total, done, status, percent, remaining } = aggregate(jobs);
  const speed = single && jobs[0].direction === "Download"
    ? jobs[0].speed ?? 0 : reading?.speed ?? 0;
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
  const pct = percent;
  const running = jobs.filter((job) => job.status === "Running");
  // Queued files have no network activity of their own. Show what blocks the active slots.
  const admitted = running.filter(job => job.waitingFor !== "queue");
  const blocked = admitted.length ? admitted : running;
  const reason = blocked[0]?.waitingFor;
  const waiting = active && reason && blocked.every(job => job.waitingFor)
    ? blocked.every(job => job.waitingFor === reason) ? networkWaitLabels[reason] : "Waiting for transfer conditions"
    : undefined;
  const verifying = active && running.every(job => job.verifying);
  const transferring = active && !verifying && !waiting;
  const waitingForConnection = waiting && running.some(job => job.waitingFor === "network" || job.waitingFor === "wifi");
  const WaitIcon = reason === "queue" || reason === "limit" ? Clock : reason === "storage" ? RotateCcw : WifiOff;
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
  const bar = <Meter active={transferring} percent={total > 0 ? Math.min(100, (100 * done) / total) : pct} color={color} reduce={reduce} />;
  const amount = <Label muted size={12}>{bytes(done)} of {bytes(total)} {label}</Label>;
  const state = waiting ?? (active ? activity : status);
  if (dashboard) {
    const title = verifying ? "Verifying upload" : transferring && total > 0 && !remaining ? "Finalizing upload" : state;
    return (
      <View style={{ gap: 6 }}>
        <View style={[layout.row, { gap: 6 }]}>
          <Icon size={14} color={color} />
          <Text style={{ flex: 1, fontSize: typeSize(12), fontFamily: fonts.bold, color }}>{title}</Text>
          <Label strong size={12}>{pct}%</Label>
        </View>
        {bar}
        <View style={[layout.row, { flexWrap: "wrap", justifyContent: "space-between" }]}>
          {amount}
          {transferring && remaining > 0 && speed > 0 && <Label muted size={12}>{timeLeft(remaining, speed)}</Label>}
        </View>
      </View>
    );
  }
  return (
    <View style={{ gap: 6 }}>
      {detail && (
        <View style={[layout.row, { gap: 6 }]}>
          <Icon size={14} color={color} />
          <Text style={{ flexShrink: 1, fontSize: typeSize(12), fontFamily: fonts.bold, color }}>
            {verifying ? "Upload sent" : state}
          </Text>
          <View style={{ flex: 1 }}>
            <Label muted size={11} lines={1}>
              {detail}
            </Label>
          </View>
        </View>
      )}
      <View style={[layout.row, { gap: 6 }]}>
        <View style={{ flex: 1 }}>{amount}</View>
        <Label strong size={12}>
          {pct}%
        </Label>
      </View>
      {bar}
      {waiting && !verifying && !detail && (
        <View style={[layout.row, { gap: 6 }]}>
          <WaitIcon size={14} color={color} />
          <View style={{ flex: 1 }}><Label muted size={12}>{waiting}</Label></View>
        </View>
      )}
      {(verifying || transferring || waitingForConnection) && (
        <View style={{ alignItems: "flex-end" }}>
          <Label muted size={12}>
            {verifying
              ? "Verifying in the background. Files appear when ready."
              : waitingForConnection ? "Waiting for connection"
              : remaining === 0 && total > 0 ? "Finalizing transfer…"
              : speed > 0 ? `${bytes(Math.round(speed))}/s${label === "uploaded" ? " avg · 10s" : ""} · ${timeLeft(remaining, speed)}`
              : live && reading && !reading.measuring ? "Waiting for upload progress…"
              : "Calculating speed…"}
          </Label>
        </View>
      )}
    </View>
  );
}

export function LatestUpload({ open }: { open: () => void }) {
  const jobs = useWorkspace(state => state.jobs);
  const { latest: job, count } = useMemo(() => currentUploads(jobs), [jobs]);
  const reduce = useReducedMotion();
  const c = useColors();
  if (!job) return null;
  return (
    <ButtonSurface
      accessibilityRole="button"
      accessibilityHint="Open Transfers"
      onPress={open}
      style={[layout.card, { borderRadius: 14, backgroundColor: c.card, borderColor: c.line, borderWidth: 1 }]}
    >
      <View style={layout.row}>
        <View style={{ flex: 1 }}><Label strong size={14} lines={1}>{job.file.name}</Label></View>
        {count > 1 && (
          <View style={{ borderRadius: 8, backgroundColor: c.tint, paddingHorizontal: 8, paddingVertical: 4 }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 11, color: c.accent }}>+{count - 1} more</Text>
          </View>
        )}
        <ChevronRight size={16} color={c.accent} />
      </View>
      <Progress key={job.id} jobs={[job]} single dashboard reduce={reduce} />
    </ButtonSurface>
  );
}

function UploadTime({ uploadedAt }: { uploadedAt?: number }) {
  const focused = useIsFocused();
  const [now, setNow] = useState(Date.now);
  const { label, refreshIn } = uploadTime(uploadedAt, now);
  useEffect(() => {
    if (!focused || !refreshIn) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, now + refreshIn - Date.now()));
    return () => clearTimeout(timer);
  }, [focused, now, refreshIn]);
  return <Label muted size={12}>{label}</Label>;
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
    account = useWorkspace((s) => s.mediaAccount),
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
  const [busy, setBusy] = useState<BatchAction>();
  const batches = tab === "Active" ? uploadBatches(jobs) : [];
  function manage(rows: Transfer[], action: BatchAction) {
    const run = () => {
      setBusy(action);
      void workspace.controlUploads(rows, action).catch(report).finally(() => setBusy(undefined));
    };
    if (action !== "cancel") return run();
    const paused = rows.filter(job => job.status === "Paused").length;
    confirm(`Cancel ${rows.length} uploads?`,
      (paused ? `This includes ${paused} paused. ` : "") +
      "Original files and completed uploads will stay intact. To upload cancelled files later, select them again.", run);
  }
  const columns = mediaColumns(useWindowDimensions().width);
  const [detailId, showDetail] = useState<string>();
  const visible = useMemo(() => {
    const matches = jobs.filter(job => tabFor(job) === tab);
    return tab === "Active" ? matches.sort((a, b) =>
      Number(a.waitingFor === "queue") - Number(b.waitingFor === "queue")) : matches;
  }, [jobs, tab]);
  const data = useMemo(() => transferRows(visible, expanded, tab !== "Active", columns),
    [visible, expanded, tab, columns]);
  const detail = detailId ? visible.find(job => job.id === detailId) : undefined;
  const overall = uploadProgress(jobs);
  const showProgress = tab === "Active" && overall.total > 0 && (overall.active || !visible.length);
  function historyFile(job: Transfer) {
    const file = files.find(f => f.id === job.file.id) ?? job.file;
    const local = job.direction === "Upload" && /^(content|file):\/\//.test(job.file.uri ?? "");
    if (file.trashed || file.deletionPending) return;
    if (job.status === "Complete") return file;
    if (job.verifying && local) return { ...file, uri: job.file.uri };
  }
  function visit(job: Transfer) {
    const file = historyFile(job);
    showDetail(file ? undefined : job.id);
    if (file) open(file, !!job.verifying);
  }
  function item(j: Transfer) {
    const f = historyFile(j);
    const time = transferTime(j);
    return (
      <View style={{ gap: 10, paddingBottom: 10 }}>
        <View style={layout.row}>
          {account && (j.file.kind === "image" || j.file.kind === "video") && !j.file.trashed && !j.file.deletionPending ? (
            <View style={{ width: 64, height: 64, borderRadius: 8, overflow: "hidden", backgroundColor: c.tint }}>
              <GalleryThumbnail file={f ?? j.file} owner={account} edge={128} square allowVideoGeneration={false}
                icon={<FileIcon file={j.file} size={44} />} />
            </View>
          ) : <FileIcon file={j.file} size={40} />}
          <View style={{ flex: 1 }}><Label strong>{j.file.name}</Label></View>
        </View>
        {tab === "Active" ? <Progress
          jobs={[j]}
          single
          reduce={reduce}
          detail={
            files.find((f) => f.id === j.file.parent)?.name ??
            j.group?.name ??
            "All files"
          }
        /> : tab === "Uploaded" ? (
          j.alreadyBackedUp ? <Label muted>Already in CloudSpace</Label> : <UploadTime uploadedAt={time} />
        ) : (
          <Label muted>{j.status === "Complete" ? "Downloaded" : j.direction + " · " + j.status}</Label>
        )}
        {tab !== "Active" && <Label muted size={12}>{[formatSize(j.file.size), time ? new Date(time).toLocaleString() : ""].filter(Boolean).join(" · ")}</Label>}
        {j.status === "Failed" && !!j.error && <Label muted>{j.error}</Label>}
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
          {f && (
            <Action
              small
              plain
              icon={f.kind === "folder" ? FolderOpen : FileText}
              title={f.kind === "folder" ? "Open folder" : "Open file"}
              onPress={() => visit(j)}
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
    <>
      <FlatList
      key={tab}
      data={data}
      initialNumToRender={5}
      maxToRenderPerBatch={5}
      windowSize={5}
      contentContainerStyle={{ paddingHorizontal: 22, paddingVertical: 12, gap: 12 }}
      ListHeaderComponent={
        <View style={{ gap: 12 }}>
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
                onPress={() => { showDetail(undefined); setTab(value); }}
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
          {tab === "Failed" && account && <RecoverUploads key={account} account={account} />}
          {showProgress && (
            <View style={card}>
              <Label strong>{overall.active ? "Overall progress" : "Last upload batch"}</Label>
              <Text accessibilityLiveRegion="polite" style={{ color: c.ink, fontFamily: fonts.bold, fontSize: typeSize(18) }}>
                {overall.completed} of {overall.total} {overall.total === 1 ? "file" : "files"} completed
              </Text>
              {!!overall.details && <Label muted size={13}>{overall.details}</Label>}
              <Progress jobs={overall.batch} reduce={reduce} />
              {batches.map(({ key, rows, running, paused }) => (
                <View key={key} style={{ gap: 6 }}>
                  <Label strong size={13} lines={1}>
                    {rows[0].file.backupVersion ? "Automatic backup" : "Upload batch"} · {rows.length} files
                  </Label>
                  {batches.length > 1 && <Label muted size={12} lines={1}>
                    {rows[0].file.name}{rows.length > 1 ? ` and ${rows.length - 1} more` : ""}
                  </Label>}
                  <View style={[layout.row, { flexWrap: "wrap", gap: 6 }]}>
                    {!!running.length && <Action small outline icon={Pause} title={`Pause (${running.length})`}
                      disabled={!!busy} onPress={() => manage(running, "pause")} />}
                    {!!paused.length && <Action small outline icon={Play} title={`Resume (${paused.length})`}
                      disabled={!!busy} onPress={() => manage(paused, "resume")} />}
                    <Action small plain danger icon={X} title={`Cancel (${rows.length})`}
                      disabled={!!busy} onPress={() => manage(rows, "cancel")} />
                  </View>
                </View>
              ))}
              {!!busy && <Label muted size={12}>Updating uploads…</Label>}
            </View>
          )}
          {!visible.length && !showProgress && (
            <View
              style={[card, { alignItems: "center", paddingVertical: 33, gap: 6 }]}
            >
              <ArrowUpDown size={28} color={c.accent} />
              <Label strong>No {tab.toLowerCase()} transfers</Label>

            </View>
          )}
        </View>
      }
      renderItem={({ item: row }) => {
        if ("day" in row) return (
          <View style={[layout.row, { justifyContent: "space-between", paddingTop: 6 }]}>
            <Label strong size={15}>{row.day}</Label>
            <Label muted size={12}>{row.count} {row.count === 1 ? "file" : "files"}</Label>
          </View>
        );
        if ("media" in row) {
          const entries = row.media.map(job => ({ ...job.file }));
          const jobFor = (file: Entry) => row.media[entries.indexOf(file)];
          return <MediaRow items={entries} columns={columns} captionIncludesName
            open={file => visit(jobFor(file))}
            longPress={file => showDetail(jobFor(file).id)}
            caption={file => {
              const job = jobFor(file);
              return (
                <ButtonSurface onPress={() => showDetail(job.id)} accessibilityLabel={"Details for " + file.name}>
                  <Label center strong lines={1} size={11}>{file.name}</Label>
                  {tab === "Failed" && <Label center muted size={11}>{job.status}</Label>}
                  {job.verifying && <Label center muted size={11}>Verifying</Label>}
                </ButtonSurface>
              );
            }} />;
        }
        if ("job" in row) {
          const job = row.job;
          if (tab === "Active") return <View style={card}>{item(job)}</View>;
          const file = job.file;
          const meta = [file.kind === "folder" ? "Folder" : formatSize(file.size),
            tab === "Failed" ? job.direction + " · " + job.status : job.verifying ? "Verifying" : undefined];
          return (
            <View style={[card, layout.row, { padding: 10, paddingRight: 4, gap: 4 }]}>
              <ButtonSurface onPress={() => visit(job)} onLongPress={() => showDetail(job.id)}
                style={[layout.row, { flex: 1, minHeight: 44 }]}>
                <FileIcon file={file} size={36} />
                <View style={{ flex: 1, gap: 3 }}>
                  <Label strong lines={1} size={13}>{file.name}</Label>
                  <Label muted size={11}>{meta.filter(Boolean).join(" · ")}</Label>
                </View>
              </ButtonSurface>
              <ButtonSurface accessibilityLabel={"Details for " + file.name} onPress={() => showDetail(job.id)}
                style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
                <Ellipsis size={17} color={c.muted} />
              </ButtonSurface>
            </View>
          );
        }
        const { id, rows } = row;
        const folder = rows[0].group!;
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
              <FileIcon file={{ kind: "folder", name: folder.name }} size={36} />
              <View style={{ flex: 1 }}>
                <Label strong size={14} lines={1}>{folder.name}</Label>
                <Label muted size={11}>{children.length} {children.length === 1 ? "file" : "files"}</Label>
              </View>
              <Chevron size={16} color={c.muted} />
            </ButtonSurface>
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
          </View>
        );
      }}
      ListFooterComponent={tab === "Active" ? (
        <>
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
        </>
      ) : undefined}
      />
      {detail && <Sheet title="Transfer details" close={() => showDetail(undefined)} dense>{item(detail)}</Sheet>}
    </>
  );
}
