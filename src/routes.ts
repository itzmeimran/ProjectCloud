import type { NativeStackScreenProps } from "@react-navigation/native-stack";
export type Tab =
  "Home" | "Files" | "Photos" | "Shared" | "Profile" | "Favorites";
export type Routes = {
  Access: {
    email?: string;
    flow?: "register" | "recover" | "login";
    sentAt?: number;
    recoveryId?: number;
    passwordChanged?: boolean;
    mode:
      | "Introduction"
      | "Welcome"
      | "Sign in"
      | "Register"
      | "Forgot password"
      | "Reset password"
      | "Verify";
  };
  Workspace: {
    tab: Tab;
    queue?: boolean;
    account?: boolean;
    folder?: string;
    search?: boolean;
    category?: import("./library/model").Kind;
  };
  Preview: { id: string; kind?: string };
  Billing: { gb: number };
  Utility: {
    page:
      | "Transfers"
      | "Trash"
      | "Edit profile"
      | "Change password"
      | "Request account deletion"
      | "Settings"
      | "Security"
      | "Notifications"
      | "Storage"
      | "Profile"
      | "Recent"
      | "Offline files"
      | "Connected devices"
      | "Login activity"
      | "Notification preferences"
      | "Automatic backup"
      | "Language"
      | "Help and support"
      | "Privacy policy"
      | "Terms"
      | "Storage plans"
      | "Duplicates"
      | "Recent uploads";
  };
};
export type Props<K extends keyof Routes> = NativeStackScreenProps<Routes, K>;
