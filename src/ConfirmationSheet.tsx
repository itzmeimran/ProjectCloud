import React from "react";
import { View } from "react-native";
import { Ban, Download,Check, CircleX, EyeOff, Flag, Hourglass, LogOut, RotateCcw, Trash2, UserMinus, X, type LucideIcon } from "lucide-react-native";
import { Action, Label, Sheet, useColors } from "./ui";

type Props = {
  title: string;
  message: string;
  icon: LucideIcon;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  cancelLabel?: string;
  cancelIcon?: LucideIcon;
  danger?: boolean;
  busy?: boolean;
  error?: string;
};

export function ConfirmationSheet({
  title, message, icon: Icon, confirmLabel, onConfirm, onCancel,
  cancelLabel = "Cancel", cancelIcon = X, danger = true, busy, error,
}: Props) {
  const c = useColors();
  const color = danger ? c.danger : c.accent;
  return (
    <Sheet dense title={title} close={onCancel} dismissible={!busy}>
      <View style={{ gap: 22, paddingTop: 8 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
          <View style={{
            width: 48, height: 48, borderRadius: 24, backgroundColor: color + "18",
            alignItems: "center", justifyContent: "center",
          }}>
            <Icon size={23} color={color} />
          </View>
          <View style={{ flex: 1 }}>
            <Label muted>{message}</Label>
          </View>
        </View>
        {!!error && <Label>{error}</Label>}
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
          <Action outline disabled={busy} icon={cancelIcon} title={cancelLabel} onPress={onCancel} style={{ flexGrow: 1 }} />
          <Action primary={!danger} danger={danger} disabled={busy} icon={busy ? Hourglass : Icon}
            title={busy ? "Please wait…" : confirmLabel} onPress={onConfirm}
            style={{ flexGrow: 1, ...(danger && { backgroundColor: "#b32739" }) }} />
        </View>
      </View>
    </Sheet>
  );
}

const actions = {
  trash: { icon: Trash2, confirmLabel: "Move to Trash" },
  exportCopy:{icon:Download,confirmLabel:"Export copy",danger:false},
  purge: { icon: Trash2, confirmLabel: "Remove" },
  empty: { icon: Trash2, confirmLabel: "Empty Trash" },
  hide: { icon: EyeOff, confirmLabel: "Hide item" },
  block: { icon: Ban, confirmLabel: "Block sender" },
  report: { icon: Flag, confirmLabel: "Report file" },
  leave: { icon: LogOut, confirmLabel: "Leave" },
  revoke: { icon: UserMinus, confirmLabel: "Remove access" },
  cancelUploads: { icon: CircleX, confirmLabel: "Cancel uploads", cancelLabel: "Keep uploads", cancelIcon: Check },
  cancelTransfer: { icon: CircleX, confirmLabel: "Cancel transfer", cancelLabel: "Keep transfer", cancelIcon: Check },
  recover: { icon: RotateCcw, confirmLabel: "Recover", danger: false },
};

// Keep the pending action scoped to the screen or drawer that requested it.
export function useConfirmation() {
  const [pending, setPending] = React.useState<Omit<Props, "onCancel">>();
  function confirm(action: keyof typeof actions, title: string, message: string, run: () => void) {
    setPending({
      ...actions[action], title, message,
      onConfirm: () => {
        setPending(undefined);
        run();
      },
    });
  }
  const confirmation = pending && <ConfirmationSheet {...pending} onCancel={() => setPending(undefined)} />;
  const dismiss = React.useCallback(() => setPending(undefined), []);
  return { confirm, confirmation, dismiss };
}
