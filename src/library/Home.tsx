import React from "react";
import { Animated, Easing, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useMotionPreference } from "./StorageRain";
import {
  ArrowRight, Video, Music, File,
  ArrowUpDown,
  FileText,
  FolderPlus,
  Trash2,
  Clock3,
  HardDrive,

  Image as PhotoIcon,
  ScanLine,
  Search,
} from "lucide-react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { ButtonSurface, fonts, typeSize, Label, layout, useColors } from "../ui";
import { storageTotals, Entry, formatSize } from "./model";
import { useWorkspace } from "../services/workspace";
import { FileIcon } from "./FileIcon";
import { LatestUpload } from "./UploadQueue";
import { MediaRow } from "./MediaRow";
import { browseRows } from "./browseLayouts";
import { useHomeStorage } from "../services/library";

const legendIconSize = 14;
const legendIconGap = 5;
const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const circumference = 2 * Math.PI * 46;

// One shrinking overlay reveals the actual arcs clockwise without animating
// the numbers, rebuilding SVG paths on each frame, or replaying on refresh.
function StorageReveal({ ready, fraction }: { ready: boolean; fraction: number }) {
  const reduce = useMotionPreference();
  const [progress] = React.useState(() => new Animated.Value(0));
  const [finished, setFinished] = React.useState(false);
  const c = useColors();
  React.useEffect(() => {
    if (finished || !ready || reduce === undefined) return;
    if (reduce) {
      progress.setValue(1);
      return;
    }
    const animation = Animated.timing(progress, {
      toValue: 1, delay: 190, duration: 950, easing: Easing.inOut(Easing.cubic),
      isInteraction: false, useNativeDriver: false,
    });
    animation.start(result => { if (result.finished) setFinished(true); });
    return () => animation.stop();
  }, [ready, reduce, finished, progress]);
  if (finished || reduce || !fraction) return null;
  return (
    <AnimatedCircle cx={51} cy={51} r={46} rotation={-90} origin="51, 51"
      stroke={c.line} strokeWidth={8} fill="none" strokeDasharray={[circumference, circumference]}
      strokeDashoffset={Animated.multiply(progress, -circumference * fraction)} />
  );
}

export type AddMode = "add" | "folder" | "gallery" | "scan";
interface Props {
  focused: boolean;
  recentFiles: Entry[];
  favoriteFiles: Entry[];
  recentUploads: Entry[];
  open: (f: Entry) => void;
  add: (m: AddMode) => void;
  search: () => void;
  storage: () => void;
  recent: () => void;
  favorites: () => void;
  uploads: () => void;
  transfers: () => void;
}
export function Home({
  focused,
  recentFiles,
  favoriteFiles,
  recentUploads,
  open,
  add,
  search,
  storage,
  recent,
  favorites,
  uploads,
  transfers,
}: Props) {
  const c = useColors(),
    name = useWorkspace((s) => s.name);
  const summary = useHomeStorage(focused);
  const h = new Date().getHours();
  function section(title: string, action?: () => void) {
    return (
      <View
        style={[layout.row, styles.sectionHeader]}
      >
        <View style={{ flex: 1 }}>
          <Label strong size={17}>
            {title}
          </Label>
        </View>
        {action && (
          <ButtonSurface accessibilityLabel={"View all " + title.toLowerCase()} onPress={action} style={styles.manage}>
            <Text style={{ color: c.accent, fontFamily: fonts.bold, fontSize: typeSize(12) }}>View all</Text>
          </ButtonSurface>
        )}
      </View>
    );
  }
  function row(f: Entry) {
    return (
      <ButtonSurface
        key={f.id}
        accessibilityRole="button"
        onPress={() => open(f)}
        style={[
          layout.row,
          {
            padding: 12,
            backgroundColor: c.card,
            borderColor: c.line,
            borderWidth: 1,
            borderRadius: 12,
          },
        ]}
      >
        <FileIcon file={f} size={38} />
        <View style={{ flex: 1 }}>
          <Label strong size={14} lines={1}>
            {f.name}
          </Label>
          <Label size={12} muted>
            {f.kind === "folder" ? "Folder" : formatSize(f.size)}
          </Label>
        </View>
      </ButtonSurface>
    );
  }
  function preview(entries: Entry[]) {
    return browseRows(entries.slice(0, 3), 3).map(group =>
      group.media
        ? <MediaRow key={group.items[0].id} items={group.items} columns={3} open={open} />
        : row(group.items[0]),
    );
  }
  const quick = [
    { title: "Transfer", mode: "transfer", icon: ArrowUpDown },
    { title: "New folder", mode: "folder", icon: FolderPlus },
    { title: "Scan", mode: "scan", icon: ScanLine },
    { title: "Add photos", mode: "gallery", icon: PhotoIcon },
  ] as const;
  return (
    <View style={styles.home}>
      <Label strong size={26}>
        {h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"},{" "}
        {name.split(" ")[0]}.
      </Label>
      <ButtonSurface accessibilityRole="button" accessibilityLabel="Search files and folders" onPress={search} style={[layout.row, styles.search, { backgroundColor: c.card, borderColor: c.line }]}>
        <Search size={17} color={c.muted} />
        <Label size={13} muted>Search files and folders</Label>
      </ButtonSurface>
      <StorageCard dashboard storage={storage} totals={summary.totals} loading={summary.loading} />
      {section("Quick actions")}
      <View style={styles.quickRow}>
        {quick.map(({ title, mode, icon: Icon }) => (
          <ButtonSurface key={mode} onPress={mode === "transfer" ? transfers : () => add(mode)} style={styles.quickAction}>
            <View style={[styles.tile, { backgroundColor: mode === "transfer" ? c.tint : c.card, borderColor: mode === "transfer" ? c.tint : c.line }]}>
              <Icon size={20} strokeWidth={1.7} color={mode === "transfer" ? c.accent : c.muted} />
            </View>
            <Label center size={11} strong>{title}</Label>
          </ButtonSurface>
        ))}
      </View>
      {focused && <LatestUpload open={transfers} />}
      {section("Recently opened", recent)}
      {preview(recentFiles)}
      {favoriteFiles.length > 0 && (
        <>
          {section("Favorites", favorites)}
          {preview(favoriteFiles)}
        </>
      )}
      {section("Recent uploads", uploads)}
      {preview(recentUploads)}
    </View>
  );
}

export function StorageCard({
  dashboard = false,
  storage,
  label = "Manage",
  inventory,
  totals,
  loading = false,
}: {
  dashboard?: boolean;
  storage?: () => void;
  inventory?: Entry[];
  totals?: ReturnType<typeof storageTotals>;
  loading?: boolean;
  label?: string;
}) {
  const c = useColors();
  const committed = useWorkspace(s => s.consumed);
  const available = useWorkspace(s => s.available);
  const plan = useWorkspace(s => s.plan);
  const { width, fontScale } = useWindowDimensions();
  const diameter = Math.min(108, Math.round(width * 0.26));
  const stack = !dashboard && (width < 285 || fontScale > 1.35);
  const numberSize = typeSize(Math.min(14, diameter * 0.16));
  const usage = React.useMemo(() => totals ?? (inventory && storageTotals(inventory)), [totals, inventory]);
  const breakdown = React.useMemo(() => {
    const groups = {
      image: { label: "Images", color: "#8054c4", bytes: 0, icon: PhotoIcon },
      video: { label: "Videos", color: "#d63863", bytes: 0, icon: Video },
      document: { label: "Docs", color: "#208661", bytes: 0, icon: FileText },
      audio: { label: "Audio", color: "#cf8b26", bytes: 0, icon: Music },
      other: { label: "Other files", color: "#347bcc", bytes: 0, icon: File },
      trash: { label: "Trash", color: "#727e90", bytes: 0, icon: Trash2 },
    };
    if (usage) for (const key of Object.keys(groups) as (keyof typeof groups)[]) groups[key].bytes = usage[key];
    const segments = Object.values(groups);
    const known = segments.reduce((sum, group) => sum + group.bytes, 0);
    const reserved = Math.max(0, Math.round(plan * 1e9) - committed - available);
    if (usage && committed > known) segments.push({ label: "Uncategorized", color: "#596680", bytes: committed - known, icon: File });
    if (reserved) segments.push({ label: "Reserved", color: "#ae7735", bytes: reserved, icon: Clock3 });
    segments.push({ label: "Free", color: c.line, bytes: available, icon: HardDrive });
    return segments;
  }, [usage, committed, available, plan, c.line]);
  const total = Math.max(Math.round(plan * 1e9), breakdown.reduce((sum, segment) => sum + segment.bytes, 0));
  const arcs = [];
  let angle = -Math.PI / 2;
  for (const segment of breakdown) {
    if (!usage || !segment.bytes || !total || segment.label === "Free") continue;
    const start = angle;
    const sweep = 2 * Math.PI * segment.bytes / total;
    angle += sweep;
    arcs.push({ ...segment, start, sweep, end: angle });
  }
  const point = (a: number) => (51 + 46 * Math.cos(a)) + " " + (51 + 46 * Math.sin(a));
  return (
    <View style={[styles.storage, { backgroundColor: c.card, borderColor: c.line }]}>
      <View style={layout.row}>
        <View style={{ flex: 1 }}><Label strong size={16}>Cloud storage</Label></View>
        {storage && <ButtonSurface accessibilityLabel={label + " cloud storage"} onPress={storage} style={[styles.manage, styles.storageManage]}>
          <Text style={{ color: c.accent, fontFamily: fonts.bold, fontSize: typeSize(12) }}>{label}</Text>
          <ArrowRight size={15} color={c.accent} />
        </ButtonSurface>}
      </View>
      <View style={[styles.chartRow, dashboard && styles.dashboardRow, stack && { flexDirection: "column" }]}>
        <View style={[styles.chart, { width: diameter, height: diameter }]}>
          <Svg width={diameter} height={diameter} viewBox="0 0 102 102" accessibilityLabel={`Storage used by file type, ${formatSize(available)} free`}>
            <Circle cx={51} cy={51} r={46} stroke={c.line} strokeWidth={8} fill="none" />
            {arcs.map(({ label: key, color, bytes, start, sweep, end }) => {
              if (bytes === total) return <Circle key={key} cx={51} cy={51} r={46} stroke={color} strokeWidth={8} fill="none" />;
              return <Path key={key} d={`M ${point(start)} A 46 46 0 ${sweep > Math.PI ? 1 : 0} 1 ${point(end)}`}
                stroke={color} strokeWidth={8} fill="none" />;
            })}
            <StorageReveal ready={!!usage} fraction={(angle + Math.PI / 2) / (2 * Math.PI)} />
          </Svg>
          <View style={[StyleSheet.absoluteFill, styles.chartCenter]}>
            <View style={styles.chartLabels}>
              <Text
                adjustsFontSizeToFit
                minimumFontScale={0.65}
                maxFontSizeMultiplier={1}
                numberOfLines={1}
                style={[styles.chartLabel, { color: c.ink, fontFamily: fonts.heading, fontSize: numberSize }]}
              >
                {formatSize(committed)}
              </Text>
              <Text
                adjustsFontSizeToFit
                minimumFontScale={0.65}
                maxFontSizeMultiplier={1}
                numberOfLines={1}
                style={[styles.chartLabel, { color: c.muted, fontFamily: fonts.body, fontSize: Math.min(9, diameter * 0.10) }]}
              >
                used of {plan} GB
              </Text>
            </View>
          </View>
        </View>
        <View style={[styles.legend, dashboard && styles.dashboardLegend, stack && { width: "100%", flex: 0 }]}>
          {breakdown.map(({ label: title, color, bytes, icon: Icon }) => {
            const amount = usage || title === "Free" || title === "Reserved"
              ? formatSize(bytes)
              : "—";
            return (
              <View key={title} style={dashboard ? [styles.dashboardItem, width < 310 && { width: "100%" }] : styles.legendItem}>
                <View style={styles.legendHeading}>
                  <Icon size={legendIconSize} strokeWidth={1.8} color={title === "Free" ? c.muted : color} style={styles.legendIcon} />
                  <View style={styles.legendTitle}>
                    <Label muted size={11}>{title}</Label>
                  </View>
                </View>
                <View style={styles.legendAmount}>
                  {dashboard ? (
                    <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65} maxFontSizeMultiplier={1}
                      style={{ color: c.ink, fontFamily: fonts.bold, fontSize: numberSize, includeFontPadding: false }}>
                      {amount}
                    </Text>
                  ) : <Label strong size={12}>{amount}</Label>}
                </View>
              </View>
            );
          })}
        </View>
      </View>
      {!usage && <Label muted size={12}>{loading ? "Calculating storage…" : "Storage breakdown unavailable."}</Label>}
    </View>
  );
}

const styles = StyleSheet.create({
  home: { gap: 12, paddingTop: 3 },
  sectionHeader: { marginTop: 12, minHeight: 24 },
  search: { minHeight: 42, paddingHorizontal: 14, borderWidth: 1, borderRadius: 11 },
  quickRow: { flexDirection: "row", gap: 4 },
  quickAction: { flex: 1, alignItems: "center", gap: 6 },
  tile: { width: 43, height: 43, borderRadius: 12, borderWidth: 1, justifyContent: "center", alignItems: "center" },
  storage: { marginTop: 4, padding: 16, borderWidth: 1, borderRadius: 16, gap: 14 },
  manage: { minHeight: 30, flexDirection: "row", alignItems: "center", gap: 5 },
  storageManage: { minHeight: 36 },
  chartRow: { flexDirection: "row", alignItems: "center", gap: 16, paddingBottom: 4 },
  chart: { flexShrink: 0 },
  chartCenter: { alignItems: "center", justifyContent: "center" },
  chartLabels: { width: "70%" },
  chartLabel: { textAlign: "center", includeFontPadding: false },
  legend: { flex: 1, minWidth: 0, flexDirection: "row", flexWrap: "wrap", rowGap: 12 },
  dashboardRow: { flexWrap: "nowrap", justifyContent: "space-between", gap: 10 },
  dashboardLegend: { flex: 0, flexShrink: 1, flexBasis: "64%", justifyContent: "space-between" },
  dashboardItem: { width: "48%" },
  legendItem: { width: "50%", paddingRight: 6 },
  legendHeading: { flexDirection: "row", alignItems: "center", gap: legendIconGap },
  legendIcon: { flexShrink: 0 },
  legendTitle: { flex: 1, minWidth: 0 },
  legendAmount: { paddingLeft: legendIconSize + legendIconGap },
});
