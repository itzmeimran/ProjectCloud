import React from "react";
import { Animated, Easing, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useMotionPreference } from "./StorageRain";
import {
  ArrowRight, Video, Music, File,
  Upload,
  Folder,
  FileText,
  FolderPlus,
  Trash2,
  Clock3,
  CircleHelp,
  HardDrive,

  Image as PhotoIcon,
  ScanLine,
  Search,
} from "lucide-react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { ButtonSurface, Action, fonts, Label, layout, useColors } from "../ui";
import { activeFiles, Entry, formatSize, Kind } from "./model";
import { useWorkspace } from "../services/workspace";
import { GalleryThumbnail } from "../media/GalleryThumbnail";
import { useStorageFiles } from "../services/library";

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
  files: Entry[];
  open: (f: Entry) => void;
  add: (m: AddMode) => void;
  search: () => void;
  storage: () => void;
  recent: () => void;
  favorites: () => void;
  category: (k: Kind) => void;
  plans: () => void;
  uploads: () => void;
}
export function Home({
  files,
  open,
  add,
  search,
  storage,
  recent,
  favorites,
  category,
  plans,
  uploads,
}: Props) {
  const c = useColors(),
    name = useWorkspace((s) => s.name);
  const account = useWorkspace(s => s.mediaAccount);
  const inventory = useStorageFiles(true, true);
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
            <Text style={{ color: c.accent, fontFamily: fonts.bold, fontSize: 12 }}>View all</Text>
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
        {f.kind === "folder" ? (
          <Folder size={21} color={c.accent} />
        ) : (
          <FileText size={21} color={c.accent} />
        )}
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
  const recently = files
    .filter((f) => f.accessed)
    .sort((a, b) => (b.accessed ?? 0) - (a.accessed ?? 0));
  const quick = [
    { title: "Upload", mode: "add", icon: Upload },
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
      <StorageCard storage={storage} inventory={inventory?.error ? undefined : inventory?.files}
        loading={!inventory} />
      {section("Quick actions")}
      <View style={styles.quickRow}>
        {quick.map(({ title, mode, icon: Icon }) => (
          <ButtonSurface key={mode} onPress={() => add(mode)} style={styles.quickAction}>
            <View style={[styles.tile, { backgroundColor: mode === "add" ? c.tint : c.card, borderColor: mode === "add" ? c.tint : c.line }]}>
              <Icon size={20} strokeWidth={1.7} color={mode === "add" ? c.accent : c.muted} />
            </View>
            <Label center size={11} strong>{title}</Label>
          </ButtonSurface>
        ))}
      </View>
      {section("Recently opened", recent)}
      <View style={{ flexDirection: "row", gap: 10 }}>
        {recently.slice(0, 2).map((f) => (
          <ButtonSurface
            key={f.id}
            accessibilityRole="button"
            onPress={() => open(f)}
            style={{
              flex: 1,
              borderRadius: 14,
              borderWidth: 1,
              borderColor: c.line,
              overflow: "hidden",
              backgroundColor: c.card,
            }}
          >
            <View
              style={{
                width: "100%",
                aspectRatio: 1.5,
                backgroundColor: c.tint,
              }}
            >
              {account && <GalleryThumbnail file={f} owner={account} edge={256} square
                icon={f.kind === "folder" ? <Folder color={c.accent} /> : <FileText color={c.accent} />} />}
            </View>
            <View style={{ padding: 10 }}>
              <Label strong size={14} lines={1}>
                {f.name}
              </Label>
              <Label muted size={12}>
                {f.kind === "image" ? "Photo · " : ""}
                {formatSize(f.size)}
              </Label>
            </View>
          </ButtonSurface>
        ))}
      </View>
      {section("Favorites", favorites)}
      {files
        .filter((f) => f.favorite)
        .slice(0, 3)
        .map(row)}
      {section("Browse by category")}
      <View style={[layout.row, { flexWrap: "wrap" }]}>
        {(
          [
            ["Photos", "image"],
            ["Videos", "video"],
            ["Documents", "document"],
            ["Audio", "audio"],
            ["Others", "other"],
          ] as const
        ).map(([t, k]) => (
          <Action key={k} small outline title={t}
            icon={{ image: PhotoIcon, video: Video, document: FileText, audio: Music, other: File }[k]}
            onPress={() => category(k)} />
        ))}
      </View>
      {section("Recent uploads", uploads)}
      {files
        .filter((f) => f.kind !== "folder")
        .sort((a,b)=>(b.created??b.modified)-(a.created??a.modified))
        .slice(0, 2)
        .map(row)}
      <View style={[layout.card, { backgroundColor: c.card }]}>
        <Label strong>More room for your files</Label>
        <Action title="Compare storage plans" icon={ArrowRight} iconPosition="end" onPress={plans} />
      </View>
    </View>
  );
}

export function StorageCard({
  storage,
  label = "Manage",
  inventory,
  loading = false,
}: {
  storage?: () => void;
  inventory?: Entry[];
  loading?: boolean;
  label?: string;
}) {
  const c = useColors();
  const committed = useWorkspace(s => s.consumed);
  const available = useWorkspace(s => s.available);
  const plan = useWorkspace(s => s.plan);
  const { width } = useWindowDimensions();
  const diameter = Math.min(108, Math.round(width * 0.26));
  const breakdown = React.useMemo(() => {
    const owned = inventory ?? [];
    const live = new Set(activeFiles(owned));
    const groups = {
      image: { label: "Images", color: "#8054c4", bytes: 0, icon: PhotoIcon },
      video: { label: "Videos", color: "#d63863", bytes: 0, icon: Video },
      document: { label: "Documents", color: "#208661", bytes: 0, icon: FileText },
      audio: { label: "Audio", color: "#cf8b26", bytes: 0, icon: Music },
      other: { label: "Other files", color: "#347bcc", bytes: 0, icon: File },
      trash: { label: "Trash", color: "#727e90", bytes: 0, icon: Trash2 },
    };
    for (const f of owned) {
      if (f.kind !== "folder") groups[live.has(f) ? f.kind : "trash"].bytes += f.size;
    }
    const segments = Object.values(groups);
    const known = segments.reduce((sum, group) => sum + group.bytes, 0);
    const reserved = Math.max(0, Math.round(plan * 1e9) - committed - available);
    if (committed > known) segments.push({ label: "Uncategorized", color: "#596680", bytes: committed - known, icon: CircleHelp });
    if (reserved) segments.push({ label: "Reserved", color: "#ae7735", bytes: reserved, icon: Clock3 });
    segments.push({ label: "Free", color: c.line, bytes: available, icon: HardDrive });
    return segments;
  }, [inventory, committed, available, plan, c.line]);
  const total = breakdown.reduce((sum, segment) => sum + segment.bytes, 0);
  const arcs = [];
  let angle = -Math.PI / 2;
  for (const segment of breakdown) {
    if (!segment.bytes || !total || segment.label === "Free") continue;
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
          <Text style={{ color: c.accent, fontFamily: fonts.bold, fontSize: 12 }}>{label}</Text>
          <ArrowRight size={15} color={c.accent} />
        </ButtonSurface>}
      </View>
      <View style={styles.chartRow}>
        <View style={[styles.chart, { width: diameter, height: diameter }]}>
          <Svg width={diameter} height={diameter} viewBox="0 0 102 102" accessibilityLabel={`Storage breakdown, ${formatSize(available)} free`}>
            <Circle cx={51} cy={51} r={46} stroke={c.line} strokeWidth={8} fill="none" />
            {arcs.map(({ label: key, color, bytes, start, sweep, end }) => {
              if (bytes === total) return <Circle key={key} cx={51} cy={51} r={46} stroke={color} strokeWidth={8} fill="none" />;
              return <Path key={key} d={`M ${point(start)} A 46 46 0 ${sweep > Math.PI ? 1 : 0} 1 ${point(end)}`}
                stroke={color} strokeWidth={8} fill="none" />;
            })}
            <StorageReveal ready={!loading} fraction={total ? 1 - available / total : 0} />
          </Svg>
          <View style={[StyleSheet.absoluteFill, styles.chartCenter]}>
            <View style={styles.chartLabels}>
              <Text
                adjustsFontSizeToFit
                minimumFontScale={0.65}
                maxFontSizeMultiplier={1}
                numberOfLines={1}
                style={[styles.chartLabel, { color: c.ink, fontFamily: fonts.heading, fontSize: Math.min(14, diameter * 0.16) }]}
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
        <View style={styles.legend}>
          {breakdown.map(({ label: title, color, bytes, icon: Icon }) => {
            const amount = inventory || title === "Free" || title === "Reserved" || title === "Uncategorized"
              ? formatSize(bytes)
              : "—";
            return (
              <View key={title} style={styles.legendItem}>
                <View style={styles.legendHeading}>
                  <Icon size={legendIconSize} strokeWidth={1.8} color={title === "Free" ? c.muted : color} style={styles.legendIcon} />
                  <View style={styles.legendTitle}>
                    <Label muted size={11}>{title}</Label>
                  </View>
                </View>
                <View style={styles.legendAmount}>
                  <Label strong size={12}>{amount}</Label>
                </View>
              </View>
            );
          })}
        </View>
      </View>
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
  legendItem: { width: "50%", paddingRight: 6 },
  legendHeading: { flexDirection: "row", alignItems: "center", gap: legendIconGap },
  legendIcon: { flexShrink: 0 },
  legendTitle: { flex: 1, minWidth: 0 },
  legendAmount: { paddingLeft: legendIconSize + legendIconGap },
});
