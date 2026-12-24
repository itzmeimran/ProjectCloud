import { formatDate } from "../dates";
import {PriorityHandle} from "./PriorityHandle";
import { NetworkSplit, RetryCountdown, SpeedMeter } from "./TransferCharts";
import { useConfirmation } from "../ConfirmationSheet";
import React, { useEffect, useMemo, useState } from "react";
import {
  View,
  FlatList,
  useWindowDimensions,
  Text,
  Animated,
  Easing,
  Platform,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useIsFocused } from "@react-navigation/native";
import {
  Ellipsis, Play, X, FolderOpen, FileText, RotateCcw, FilePlus2,
  Upload, Download,
  Clock,
  WifiOff, Wifi, Signal,
  Check,
  ChevronRight,
  ChevronDown, ChevronUp,
  Pause,
  AlertCircle,
} from "lucide-react-native";
import { EmptyTransfers, TransferActions, TransferCard, TransferTabs, type TransferTab } from "./TransferControls";
import { FileIcon } from "./FileIcon";
import { GalleryThumbnail } from "../media/GalleryThumbnail";
import { prioritizeUpload, observeUploadProgress, readUploadActivity, type UploadActivity } from "../services/libraryQueue";
import { aggregate, TransferMeter } from "./transferMeter";
import { networkWaitLabels, useWorkspace, workspace, type Transfer } from "../services/workspace";
import { ButtonSurface, Label, Action, layout, fonts, typeSize, Sheet, notify, report, useColors } from "../ui";
import { pickFolder } from "./deviceFolder";
import { chooseDocuments } from "./chooseDocuments";
import { Import } from "./Import";
import { FailedTransfersScreen } from "./FailedTransfersScreen";
import { useLibraryRevision } from "../services/library";
import { api } from "../services/supabase";
import { useOffline } from "../services/connection";
import { uploadBatches, uploadProgress, uploadTime, type BatchAction } from "./uploadProgress";
import { formatSize, type Entry } from "./model";
import { mediaColumns } from "./browseLayouts";
import { MediaRow } from "./MediaRow";
import { latestSummary,historyTotals, transferRows, transferTime } from "./transferHistory";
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
function useUploadActivity(account?: string) {
  const focused = useIsFocused();
  const [activity, setActivity] = useState<UploadActivity>();
  useEffect(() => {
    if (!focused || !account) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh(account: string) {
      const request = readUploadActivity(account);
      if (!request) return;
      const sample = await request.catch(() => undefined);
      if (stopped) return;
      setActivity(sample);
      timer = setTimeout(() => refresh(account), 1000);
    }
    void refresh(account);
    return () => { stopped = true; clearTimeout(timer); };
  }, [focused, account]);
  return focused && account ? activity : undefined;
}

function UploadConnections({ activity }: { activity?: UploadActivity }) {
  const c = useColors();
  if (!activity) return null;
  const { wifi, mobile, other } = activity;
  function network(title: string, Icon: typeof Wifi, amount: number) {
    return (
      <View style={{ flex: 1, gap: 4 }}>
        <View style={[layout.row, { gap: 6 }]}>
          <Icon size={16} color={amount > 0 ? c.accent : c.muted} />
          <Label size={12} muted>{title}</Label>
        </View>
        <Label size={15} strong>{bytes(amount)}</Label>
      </View>
    );
  }
  return (
    <View style={{ borderTopWidth: 1, borderColor: c.line, paddingTop: 12, gap: 9 }}>
      <Label strong size={13}>Upload traffic · last 5 seconds</Label>
      <View style={layout.row}>
        {network("Wi-Fi", Wifi, wifi)}
        {network("Mobile data", Signal, mobile)}
      </View>
      <NetworkSplit wifi={wifi} mobile={mobile} other={other} />
      {activity.sharedSeconds > 0 && <Label strong size={12}>Both networks sent data in the same second</Label>}
      {other > 0 && <Label muted size={12}>Default or VPN connection · {bytes(other)}</Label>}
    </View>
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
  networkRate,
}: {
  jobs: Transfer[];
  detail?: string;
  dashboard?: boolean;
  reduce: boolean;
  single?: boolean;
  networkRate?: number;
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
    { total, done, status, percent, remaining, calculating } = aggregate(jobs);
  const speed = single && jobs[0].direction === "Download"
    ? jobs[0].speed ?? 0 : networkRate ?? reading?.speed ?? 0;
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
        ? c.accent
        : status === "Paused"
          ? (dark ? "#FBC373" : "#905B07")
          : c.danger;
  const pct = Math.floor(percent);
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
  const WaitIcon = reason === "network" || reason === "wifi" ? WifiOff : reason === "storage" ? RotateCcw : Clock;
  const Icon = verifying
    ? Check
    : waiting
    ? WaitIcon
    : active
      ? (label === "uploaded" ? Upload : Download)
      : status === "Complete"
        ? Check
        : status === "Paused"
          ? Pause
          : AlertCircle;
  const activity = label === "uploaded" ? "Uploading" : "Downloading";
  const bar = <Meter active={transferring} percent={percent} color={color} reduce={reduce} />;
  const amount = <Label muted size={12}>{single
    ? bytes(done) + " of " + bytes(total) + " " + (jobs[0].verifying ? "sent" : label)
    : "Queue progress · " + bytes(done) + " of " + bytes(total)}</Label>;
  const finalizing = transferring && !calculating && total > 0 && !remaining;
  const title = verifying ? "Verifying upload" : finalizing ? "Finalizing transfer" : waiting ?? (active ? activity : status);
  const showSpeed = transferring && !finalizing && speed > 0;
  const timing = showSpeed && !calculating && remaining > 0 ? timeLeft(remaining, speed) : undefined;
  return (
    <View style={{ gap: dashboard ? 6 : 8 }}>
      <View style={[layout.row, { gap: 6 }]}>
        <Icon size={14} color={color} />
        <Text style={{ flex: 1, fontSize: typeSize(12), fontFamily: fonts.bold, color }}>{title}</Text>
        {detail && <View style={{ flexShrink: 1 }}><Label muted size={11}>{detail}</Label></View>}
        <Label strong size={12}>{calculating ? "Calculating…" : pct + "%"}</Label>
      </View>
      {!calculating && bar}
      {(!calculating || showSpeed) && (
        <View style={[layout.row, { gap: 8 }]}>
          <View style={{ flex: 1, gap: 3 }}>
            {!calculating && amount}
            {!!timing && <Label muted size={12}>{timing}</Label>}
          </View>
          {showSpeed && <SpeedMeter rate={speed} />}
        </View>
      )}
      {verifying && !dashboard && <Label muted size={12}>Files appear when verification finishes.</Label>}
    </View>
  );
}

export function LatestUpload({ open }: { open: () => void }) {
  const jobs = useWorkspace(state => state.jobs);
  const account = useWorkspace(state => state.mediaAccount);
  const overall = useMemo(() => uploadProgress(jobs), [jobs]);
  const reduce = useReducedMotion();
  const c = useColors();
  const [hidden,hide]=useState<string>();
  const current = overall.batch.find(j => j.status === "Running" || j.status === "Paused" || j.status === "Cancelling");
  const batch = current?.session ?? current?.id;
  const traffic = useUploadActivity(overall.active && hidden !== batch ? account : undefined);
  if (!overall.active || hidden === batch) return null;
  return (
    <ButtonSurface
      accessibilityRole="button"
      accessibilityHint="Open Transfers"
      onPress={open}
      style={[layout.card, { borderRadius: 14, backgroundColor: c.card, borderColor: c.line, borderWidth: 1 }]}
    >
      <View style={layout.row}>
        <View style={{ flex: 1 }}><Label strong size={14}>Upload progress</Label></View>
        <Label muted size={12}>{overall.completed} of {overall.total} done</Label>
        <Action small plain iconOnly title="Hide upload progress" icon={X} onPress={()=>hide(batch)}/>
      </View>
      <Progress networkRate={traffic?.bytesPerSecond} jobs={overall.batch} dashboard reduce={reduce} />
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

function tabFor(job: Transfer) {
  if (job.direction === "Upload" && (job.status === "Complete" || (job.status === "Running" && job.verifying))) return "Uploaded";
  if (job.status === "Complete") return "Downloaded";
  if (job.status === "Failed" || job.status === "Cancelled") return job.status;
  return "Active";
}

function UploadProgressCard({ overall, reduce, busy, children }: {
  overall: ReturnType<typeof uploadProgress>;
  reduce: boolean;
  busy: boolean;
  children: React.ReactNode;
}) {
  const c = useColors();
  const account = useWorkspace(state => state.mediaAccount);
  const traffic = useUploadActivity(account);
  const [expandedProgress, setExpandedProgress] = useState(false);
  return (
    <TransferCard>
      <View style={layout.row}>
        <View style={{ flex: 1 }}><Label strong size={16}>Upload progress</Label></View>
        <Text accessibilityLiveRegion="polite" style={{ color: c.accent, fontFamily: fonts.bold, fontSize: typeSize(13) }}>
          {overall.completed} of {overall.total} done
        </Text>
      </View>
      <Progress networkRate={traffic?.bytesPerSecond} jobs={overall.batch} reduce={reduce} />
      <Label muted size={12}>Completed in this queue · {bytes(overall.completedBytes)}</Label>
      {expandedProgress && <><UploadConnections activity={traffic} />
        {children}</>}
      {!!busy && <Label muted size={12}>Updating uploads…</Label>}
      <ButtonSurface accessibilityRole="button" accessibilityState={{ expanded: expandedProgress }}
        onPress={() => setExpandedProgress(value => !value)}
        style={[layout.row, { alignSelf: "flex-end", minHeight: 44, gap: 5 }]}>
        <Text style={{ color: c.accent, fontFamily: fonts.bold, fontSize: typeSize(13) }}>
          {expandedProgress ? "Hide details" : "See details"}
        </Text>
        {expandedProgress ? <ChevronUp size={16} color={c.accent} /> : <ChevronDown size={16} color={c.accent} />}
      </ButtonSurface>
    </TransferCard>
  );
}

export function UploadQueue({ open }: { open: (f: Entry, localOnly?: boolean) => void }) {
  const { confirm, confirmation } = useConfirmation();
  const c = useColors(),
    jobs = useWorkspace((s) => s.jobs),
    account = useWorkspace((s) => s.mediaAccount),
    files = useWorkspace((s) => s.files),
    reduce = useReducedMotion();
  const [expanded, set] = useState<string[]>([]),
    [pending, choose] = useState<Entry[]>([]);
  const [tab, setTab] = useState<TransferTab>("Active");
  const revision=useLibraryRevision();
  const offline=useOffline();
  const focused=useIsFocused();
  const [history,setHistory]=useState<{account:string; missing:Set<string>; failed?:boolean}>();
  const [retryHistory,retry]=useState(0);
  useEffect(()=>{
    if(!account || !focused || tab!=="Uploaded" || offline)return;
    const controller=new AbortController();
    const ids=[...new Set(useWorkspace.getState().jobs.filter(j=>j.direction==="Upload" && j.status==="Complete" &&
      (!j.file.owner || j.file.owner===account)).map(j=>j.file.id))];
    async function check(owner:string){
      const missing=new Set<string>();
      for(let i=0;i<ids.length;i+=2000){
        if(controller.signal.aborted)return;
        const {data,error}=await api.rpc("cloud_missing_uploads",{file_ids:ids.slice(i,i+2000)}).abortSignal(controller.signal);
        if(error || !Array.isArray(data))throw Error("History unavailable");
        for(const id of data)missing.add(id);
      }
      if(!controller.signal.aborted)setHistory({account:owner,missing});
    }
    void check(account).catch(()=>{
      if(!controller.signal.aborted)setHistory(prev=>({account,missing:prev?.account===account?prev.missing:new Set<string>(),failed:true}));
    });
    return ()=>controller.abort();
  },[account,focused,tab,revision,offline,retryHistory]);
  const [readingFolder, setReadingFolder] = useState(false);
  async function chooseFolder() {
    setReadingFolder(true);
    try {
      choose(await pickFolder(account, null));
    } catch (error) {
      report(error);
    } finally {
      setReadingFolder(false);
    }
  }
  function pickFiles() {
    void chooseDocuments().then(entries => choose(entries ?? [])).catch(report);
  }
  function cancelTransfer(job: Transfer) {
    confirm("cancelTransfer", "Cancel " + job.direction.toLowerCase() + "?",
      "Stop transferring “" + job.file.name + "”? The original file will stay in place.",
      () => void workspace.cancel(job.id).catch(report));
  }
  const [busy, setBusy] = useState<BatchAction>();
  const batches = tab === "Active" ? uploadBatches(jobs) : [];
  function manage(rows: Transfer[], action: BatchAction) {
    const run = () => {
      setBusy(action);
      void workspace.controlUploads(rows, action).catch(report).finally(() => setBusy(undefined));
    };
    if (action !== "cancel") return run();
    const paused = rows.filter(job => job.status === "Paused").length;
    confirm("cancelUploads", `Cancel ${rows.length} uploads?`,
      (paused ? `This includes ${paused} paused. ` : "") +
      "Original files and completed uploads will stay intact. To upload cancelled files later, select them again.", run);
  }
  const columns = mediaColumns(useWindowDimensions().width);
  const [detailId, showDetail] = useState<string>();
  const prune=useWorkspace(s=>s.prefs["Clean history"]);
  const [now,updateTime]=useState(Date.now);
  useEffect(()=>{
    if(!prune)return;
    const timer=setInterval(()=>updateTime(Date.now()),60000);
    return ()=>clearInterval(timer);
  },[prune]);
  const visible = useMemo(() => {
    const matches = jobs.filter(job => tabFor(job) === tab &&
      !(tab==="Uploaded" && job.status==="Complete" && (job.file.trashed || job.file.deletionPending ||
        (history?.account===account && history?.missing.has(job.file.id)))) &&
      !(prune && job.status==="Complete" && transferTime(job)>0 && transferTime(job)<now-30*86400000));
    return tab === "Active" ? matches.sort((a, b) =>
      Number(a.waitingFor === "queue") - Number(b.waitingFor === "queue") || (b.priorityAt ?? 0) - (a.priorityAt ?? 0)) : matches;
  }, [jobs, tab,prune,now,history,account]);
  const totals=useMemo(()=>({...historyTotals(visible),last:latestSummary(visible)}),[visible]);
  const data = useMemo(() => transferRows(visible, expanded, tab !== "Active", columns),
    [visible, expanded, tab, columns]);
  async function promote(job: Transfer) {
    if (!account) return;
    const priorityAt = await prioritizeUpload(account, job.id);
    if (!priorityAt || account !== useWorkspace.getState().mediaAccount) return;
    notify("Moved to the front of its upload queue");
    useWorkspace.setState(state => ({ jobs: state.jobs.map(item =>
      item.id === job.id && item.waitingFor === "queue" ? { ...item, priorityAt } : item) }));
  }
  const detail = detailId ? visible.find(job => job.id === detailId) : undefined;
  const overall = uploadProgress(jobs);
  const showProgress = tab === "Active" && overall.active;
  const empty = !visible.length && !showProgress;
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
    const actions = (
      <TransferActions job={j} disabled={!!busy}
        onToggle={() => void workspace.control(j.id, j.status === "Running" ? "pause" : "resume").catch(report)}
        onCancel={() => cancelTransfer(j)} />
    );
    return (
      <View style={{ gap: 12 }}>
        <View style={[layout.row, { gap: 10 }]}>
          {account && (j.file.kind === "image" || j.file.kind === "video") && !j.file.trashed && !j.file.deletionPending ? (
            <View style={{ width: 44, height: 44, borderRadius: 11, overflow: "hidden", backgroundColor: c.tint }}>
              <GalleryThumbnail file={f ?? j.file} owner={account} edge={128} square allowVideoGeneration={false}
                icon={<FileIcon file={j.file} size={36} />} />
            </View>
          ) : <FileIcon file={j.file} size={40} />}
          <View style={{ flex: 1, gap: 3 }}>
            <Label strong size={14} lines={tab === "Active" ? 2 : undefined}>{j.file.name}</Label>
            {tab === "Active" && <Label muted size={12} lines={1}>
              {files.find(file => file.id === j.file.parent)?.name ?? j.group?.name ?? "All files"}
            </Label>}
          </View>
{j.direction === "Upload" && actions}
        </View>
        {tab === "Active" ? <Progress
          jobs={[j]}
          single
          reduce={reduce}
        /> : tab === "Uploaded" ? (
          j.verifying ? <Label muted size={12}>Verifying upload</Label> : j.alreadyBackedUp ? <Label muted>Already in ProjectCloud</Label> : <UploadTime uploadedAt={time} />
        ) : (
          <Label muted>{j.status === "Complete" ? "Downloaded" : j.direction + " · " + j.status}</Label>
        )}
        {j.direction === "Download" && actions}
        {j.status === "Running" && !!j.retryAt && !j.verifying && !["network", "wifi", "queue"].includes(j.waitingFor ?? "") &&
          <RetryCountdown key={j.retryAt} until={j.retryAt} />}
        {j.direction === "Upload" && j.status === "Running" && j.waitingFor === "queue" &&
          <PriorityHandle disabled={!!busy} priority={!!j.priorityAt} promote={()=>promote(j).catch(report)}/>}
        {tab !== "Active" && <Label muted size={12}>{[formatSize(j.file.size), time ? formatDate(time) : ""].filter(Boolean).join(" · ")}</Label>}
        {j.status === "Failed" && !!j.error && <Label muted>{j.error}</Label>}
        {(f || j.status === "Failed") && <View style={[layout.row, { flexWrap: "wrap", gap: 8 }]}>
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
            <>
              <Action small icon={RotateCcw} title="Retry" onPress={() => workspace.control(j.id, "retry").catch(report)} />
              <Action small plain danger icon={X} title="Cancel" onPress={() => workspace.cancel(j.id).catch(report)} />
            </>
          )}
        </View>}
      </View>
    );
  }
  if (tab === "Failed" && account) return (
    <FailedTransfersScreen key={account} account={account} header={<>
      <Label size={28} strong>Transfers</Label>
      <TransferTabs selected={tab} onChange={value => { showDetail(undefined); setTab(value); }} />
    </>} />
  );
  return (
    <>
      <FlatList
        key={tab}
        data={data}
        initialNumToRender={5}
        maxToRenderPerBatch={5}
        windowSize={5}
        contentContainerStyle={{ paddingHorizontal: 22, paddingTop: 12, paddingBottom: 80, gap: 12,
          width: "100%", maxWidth: 800, alignSelf: "center" }}
        ListHeaderComponent={
          <View style={{ gap: 14 }}>
            <View style={[layout.row, { minHeight: 44 }]}>
              <View style={{ flex: 1 }}><Label size={28} strong>Transfers</Label></View>
              {tab === "Active" && !empty && (
                <Action small icon={FilePlus2} title="Add files" onPress={pickFiles} />
              )}
            </View>
            {tab === "Active" && (
              <Action small outline icon={FolderOpen} disabled={readingFolder}
                title={readingFolder ? "Reading folder…" : "Upload a folder"} onPress={chooseFolder} />
            )}
            <TransferTabs selected={tab} onChange={value => { showDetail(undefined); setTab(value); }} />
            {(tab==="Uploaded"||tab==="Downloaded") && <TransferCard>
              <Label strong size={14}>Completed transfers</Label>
              {tab==="Uploaded" && (offline ? <Label muted>Offline · Showing saved history</Label> :
                history?.failed && <Action small outline icon={Upload} title="Could not check Trash. Retry" onPress={()=>retry(n=>n+1)} />)}
              {totals.last && <Label muted size={13}>Latest · {formatSize(totals.last.size)} in {totals.last.seconds}s · {formatSize(totals.last.speed)}/s including queue time</Label>}
              <Label muted size={13}>Today · {totals.day.count} files · {formatSize(totals.day.bytes)}</Label>
              <Label muted size={13}>Last 7 days · {totals.seven.count} files · {formatSize(totals.seven.bytes)}</Label>
              <Label muted size={13}>Last 30 days · {totals.thirty.count} files · {formatSize(totals.thirty.bytes)}</Label>
            </TransferCard>}
            {showProgress && (
              <UploadProgressCard overall={overall} reduce={reduce} busy={!!busy}>
                {batches.map(({ key, rows, running, paused }) => (
                  <View key={key} style={{ gap: 8, borderTopWidth: 1, borderColor: c.line, paddingTop: 12 }}>
                    <Label strong size={13} lines={1}>
                      {rows[0].file.backupVersion ? "Automatic backup" : "Upload batch"} · {rows.length} {rows.length === 1 ? "file" : "files"}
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
              </UploadProgressCard>
            )}
            {empty && <EmptyTransfers tab={tab} choose={pickFiles} />}
            {empty && tab === "Active" && overall.total > 0 && (
              <Label muted center size={12}>Last upload batch · {overall.completed} of {overall.total} completed</Label>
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
                    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 3 }}>
                      <View style={{ flexShrink: 1 }}><Label center strong lines={1} size={11}>{file.name}</Label></View>
                      <ChevronRight size={13} color={c.muted} />
                    </View>
                    {tab === "Failed" && <Label center muted size={11}>{job.status}</Label>}
                    {job.verifying && <Label center muted size={11}>Verifying</Label>}
                  </ButtonSurface>
                );
              }} />;
          }
          if ("job" in row) {
            const job = row.job;
            if (tab === "Active") return <TransferCard>{item(job)}</TransferCard>;
            const file = job.file;
            const meta = [file.kind === "folder" ? "Folder" : formatSize(file.size),
              tab === "Failed" ? job.direction + " · " + job.status : job.verifying ? "Verifying" : undefined];
            return (
              <TransferCard style={[layout.row, { padding: 10, paddingRight: 4, gap: 4 }]}>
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
              </TransferCard>
            );
          }
          const { id, rows } = row;
          const folder = rows[0].group!;
          const children = rows.filter((j) => j.file.kind !== "folder"),
            show = expanded.includes(id),
            Chevron = show ? ChevronDown : ChevronRight;
          return (
            <TransferCard key={id}>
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
            </TransferCard>
          );
        }}
      />
      {!!pending.length && (
        <Sheet title="Upload destination" close={() => choose([])}>
          <Import cancel={() => choose([])} entries={pending} parent={null} finish={() => { choose([]); setTab("Active"); }} />
        </Sheet>
      )}
      {detail && <Sheet title="Transfer details" close={() => showDetail(undefined)} dense>{item(detail)}</Sheet>}
      {confirmation}
    </>
  );
}
