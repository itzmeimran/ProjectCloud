import React from "react";
import { Clipboard, Share, View } from "react-native";
import { Copy, Share2, Inbox } from "lucide-react-native";
import { recipientCode } from "../services/recipientCode";
import { Action, Label, layout, report, useColors } from "../ui";

export function RecipientCard({ account, notify }: { account: string; notify: (message: string) => void }) {
  const c = useColors();
  const code = recipientCode(account);
  return (
    <View style={[layout.row, { gap: 0, backgroundColor: c.tint, borderRadius: 18, padding: 12, paddingLeft: 16, flexWrap: "wrap" }]}>
      <View style={{ gap: 4, flexGrow: 1 }}>
        <Label muted size={12}>My recipient code</Label>
        <Label strong size={16}>{code}</Label>
      </View>
      <Action small plain icon={Inbox} title="Request files" onPress={()=>Share.share({message:"Please share your files with me in ProjectCloud. Open file actions, choose Share and enter my recipient code "+code+"."}).catch(report)}/>
      <Action plain iconOnly icon={Copy} title="Copy recipient code" onPress={() => {
        Clipboard.setString(code);
        notify("Recipient code copied");
      }} />
      <Action plain iconOnly icon={Share2} title="Share recipient code"
        onPress={() => Share.share({ message: code }).catch(report)} />
    </View>
  );
}
