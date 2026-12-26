import {recordUsage} from "./storageInsights";
import React from "react";
import { Animated, Easing, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { ArrowRight, Video, Music, File, FileText, Trash2, Clock3, HardDrive, Image as PhotoIcon } from "lucide-react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { ButtonSurface, fonts, typeSize, Label, layout, useColors } from "../ui";
import { storageTotals, type Entry, formatSize } from "./model";
import { personalize, useWorkspace } from "../services/workspace";
import { useMotionPreference } from "../useMotionPreference";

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

function AnimatedUsage({bytes}:{bytes:number}){
 const reduce=useMotionPreference();
 const [value]=React.useState(()=>new Animated.Value(bytes));
 const [shown,set]=React.useState(bytes);
 React.useEffect(()=>{
   const token=value.addListener(({value:n})=>set(Math.round(n)));
   const transition=Animated.timing(value,{toValue:bytes,duration:reduce===false?360:0,useNativeDriver:false});
   transition.start();
   return ()=>{transition.stop();value.removeListener(token)};
 },[bytes,value,reduce]);
 return <>{formatSize(shown)}</>
}
export function StorageCard({
  storage,
  label = "Manage",
  inventory,
  totals,
  vaultBytes = totals?.vaultBytes,
  loading = false,
}: {
  storage?: () => void;
  inventory?: Entry[];
  totals?: ReturnType<typeof storageTotals> & { vaultBytes?: number };
  vaultBytes?: number;
  loading?: boolean;
  label?: string;
}) {
  const c = useColors();
  const committed = useWorkspace(s => s.consumed);
  const samples=useWorkspace(s=>s.personal.samples);
  const account=useWorkspace(s=>s.mediaAccount);
  React.useEffect(()=>{
    if(!account || loading)return;
    const day=new Date().toLocaleDateString();
    const previous=samples?.at(-1);
    if(previous?.day!==day||previous.bytes!==committed)
      void personalize(p=>({...p,samples:recordUsage(p.samples??[],day,committed)})).catch(()=>{});
  },[account,committed,loading,samples]);
  const available = useWorkspace(s => s.available);
  const plan = useWorkspace(s => s.plan);
  const planLabel = plan >= 1000 ? `${Number((plan / 1000).toFixed(2))} TB` : `${plan} GB`;
  const { width } = useWindowDimensions();
  const compact = width < 370;
  const diameter = Math.min(108, Math.round(width * (compact ? 0.23 : 0.26)));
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
    if (usage && vaultBytes) segments.push({ label: "Private vault", color: "#596680", bytes: vaultBytes, icon: File });
    const difference = committed - known - (vaultBytes ?? 0);
    if (usage && difference > 0) segments.push({ label: "Pending sync", color: "#937960", bytes: difference, icon: Clock3 });
    if (reserved) segments.push({ label: "Reserved", color: "#ae7735", bytes: reserved, icon: Clock3 });
    segments.push({ label: "Free", color: c.line, bytes: available, icon: HardDrive });
    return segments;
  }, [usage, vaultBytes, committed, available, plan, c.line]);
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
      <View style={[layout.row, styles.storageManage]}>
        <View style={{ flex: 1 }}><Label strong size={16}>Cloud storage</Label></View>
        {storage && <ButtonSurface accessibilityLabel={label === "Plans" ? "Compare storage plans" : "Manage cloud storage"} onPress={storage} style={[styles.manage, styles.storageManage]}>
          <Text style={{ color: c.accent, fontFamily: fonts.bold, fontSize: typeSize(12) }}>{label}</Text>
          <ArrowRight size={15} color={c.accent} />
        </ButtonSurface>}
      </View>
      <View style={[styles.chartRow, { gap: compact ? 10 : 16 }]}>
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
                <AnimatedUsage bytes={committed}/>
              </Text>
              <Text
                adjustsFontSizeToFit
                minimumFontScale={0.65}
                maxFontSizeMultiplier={1}
                numberOfLines={1}
                style={[styles.chartLabel, { color: c.muted, fontFamily: fonts.body, fontSize: Math.min(9, diameter * 0.10) }]}
              >
                used of {planLabel}
              </Text>
            </View>
          </View>
        </View>
        <View style={styles.legend}>
          {Array.from({ length: Math.ceil(breakdown.length / 2) }, (_, row) => (
            <View key={row} style={{ flexDirection: "row", gap: compact ? 8 : 12 }}>
              {[0, 1].map(column => {
                const item = breakdown[row * 2 + column];
                if (!item) return <View key="empty" style={styles.legendItem} />;
                const { label: title, color, bytes, icon: Icon } = item;
                const amount = usage || title === "Free" || title === "Reserved"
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
                    <View style={!compact && styles.legendAmount}>
                        <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65} maxFontSizeMultiplier={1}
                          style={{ color: c.ink, fontFamily: fonts.bold, fontSize: numberSize, includeFontPadding: false }}>
                          {amount}
                        </Text>
                    </View>
                  </View>
                );
              })}
            </View>
          ))}
        </View>
      </View>
      {!usage && <Label muted size={12}>{loading ? "Calculating storage…" : "Storage breakdown unavailable."}</Label>}
    </View>
  );
}

const styles = StyleSheet.create({
  storage: { marginTop: 4, padding: 16, borderWidth: 1, borderRadius: 16, gap: 14 },
  manage: { minHeight: 30, flexDirection: "row", alignItems: "center", gap: 5 },
  storageManage: { minHeight: 36 },
  chartRow: { flexDirection: "row", alignItems: "center", paddingBottom: 4 },
  chart: { flexShrink: 0 },
  chartCenter: { alignItems: "center", justifyContent: "center" },
  chartLabels: { width: "70%" },
  chartLabel: { textAlign: "center", includeFontPadding: false },
  legend: { flex: 1, minWidth: 0, gap: 14 },
  legendItem: { flex: 1, minWidth: 0, gap: 3 },
  legendHeading: { flexDirection: "row", alignItems: "center", gap: legendIconGap },
  legendIcon: { flexShrink: 0 },
  legendTitle: { flex: 1, minWidth: 0 },
  legendAmount: { paddingLeft: legendIconSize + legendIconGap },
});
