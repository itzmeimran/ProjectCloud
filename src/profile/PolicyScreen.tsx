import React, { useState } from "react";
import { View } from "react-native";
import {
  ChevronsDownUp, ChevronsUpDown, CloudUpload, Files, HardDrive, Network, Share2,
  ShieldCheck, SlidersHorizontal, Smartphone, Trash2, UserRound, UserRoundMinus, type LucideIcon,
} from "lucide-react-native";
import type { Props } from "../routes";
import { Action, brand, Label, layout } from "../ui";
import { ProfilePage } from "./ProfilePage";
import { ExpandableRow, SettingsGroup } from "./SettingsGroup";

const policies: Record<"Privacy policy" | "Terms", [LucideIcon, string, string][]> = {
  "Privacy policy": [
    [UserRound, "Your account", `${brand} uses your email address, profile details and sign-in information to identify your account, protect access and display your profile. Login activity keeps up to 50 recorded sign-ins per account, including the session identifier, device platform and sign-in time. Supabase provides authentication and database services.`],
    [HardDrive, "Files and storage", "Uploaded files, names, sizes, dates and folder information are stored in the cloud so you can browse, preview and retrieve them. The app also keeps settings, transfer records, cached previews and offline files on your device."],
    [Smartphone, "Device permissions", "On first launch, Android may ask for notifications and access to photos and videos. Notifications can show transfer progress on your lock screen. You can decline either permission or change it later in Android settings. For other documents, you choose files or folders through the system picker."],
    [CloudUpload, "Automatic backup", "Granting media access does not start backup. When you enable it, the app checks accessible folders and uploads new media according to your Backup settings. This may include screenshots and images from messaging apps. You can restrict backup to the camera folder, exclude videos or turn backup off."],
    [Share2, "Sharing and access", "People with your recipient code can look up your account to share files with you. The code does not give them access to your files. When you share, recipients can see shared content and your owner code. The service records permissions, expiry dates and sharing activity to manage access."],
    [Trash2, "Deletion and recovery", "Items in Trash count toward storage and are scheduled for permanent deletion 30 days after you move them there. Clearing Trash frees your space immediately and moves the items to central Trash. An administrator may still recover them before the original deadline."],
    [SlidersHorizontal, "Your controls", "Edit your profile and security settings from Profile. To request removal of your account and stored data, open account settings and choose Request account deletion. The service owner reviews the request. Uninstalling the app does not delete cloud files."],
  ],
  Terms: [
    [UserRound, "Using your account", `These terms cover your use of ${brand} to store, back up and share files. Keep your password and verification codes private. A recipient code is for sharing files and should never be used as a sign-in credential.`],
    [Files, "Your content", "You retain your rights to your content. Only upload or share material you have permission to use. You allow the service to store, copy, process and transmit that content to provide features such as previews, backups and sharing."],
    [ShieldCheck, "Acceptable use", "Do not distribute malware, violate another person’s privacy or intellectual property, interfere with the service, bypass access controls or attempt to access another account without permission."],
    [Share2, "Sharing responsibly", "Verify the recipient code and choose the appropriate permissions before sharing. Folder access may extend to files inside it. Removing access or setting an expiry cannot recall copies that recipients have already saved."],
    [Network, "Transfers and charges", "New installations allow mobile data by default. On supported devices, uploads can use Wi-Fi and mobile data together. Your carrier may charge for data. Choose Wi-Fi only in Backup to restrict transfers."],
    [CloudUpload, "Backup and storage limits", "Transfers depend on your connection, available storage, device permissions and system restrictions. Check Transfers before deleting originals and keep independent copies of important files. Turning backup off does not cancel queued uploads or remove existing cloud copies."],
    [UserRoundMinus, "Closing your account", "Save any files you want to keep before requesting account deletion. The service owner reviews requests before removal. Once files are permanently deleted, you may be unable to recover them."],
  ],
};

export function PolicyScreen({ page, navigation }: {
  page: keyof typeof policies;
  navigation: Props<"Utility">["navigation"];
}) {
  const sections = policies[page];
  const [open, setOpen] = useState<string[]>([sections[0][1]]);
  const allOpen = open.length === sections.length;

  return (
    <ProfilePage title={page} navigation={navigation}>
      <Label muted size={14}>
        {page === "Privacy policy"
          ? "How " + brand + " uses your information and what you can control."
          : "Your responsibilities when storing, backing up and sharing files with " + brand + "."}
      </Label>
      <View style={{ gap: 4, paddingBottom: 24 }}>
        <View style={[layout.row, { justifyContent: "space-between", flexWrap: "wrap" }]}>
          <Label strong size={16}>{sections.length} sections</Label>
          <Action small plain icon={allOpen ? ChevronsDownUp : ChevronsUpDown}
            title={allOpen ? "Collapse all" : "Expand all"}
            onPress={() => setOpen(allOpen ? [] : sections.map(([, title]) => title))} />
        </View>
        <SettingsGroup inset={62}>
          {sections.map(([icon, title, body]) => (
            <ExpandableRow key={title} title={title} icon={icon} expanded={open.includes(title)}
              toggle={() => setOpen(current => current.includes(title)
                ? current.filter(value => value !== title) : [...current, title])}>
              <View style={{ paddingBottom: 10 }}><Label size={14}>{body}</Label></View>
            </ExpandableRow>
          ))}
        </SettingsGroup>
      </View>
    </ProfilePage>
  );
}
