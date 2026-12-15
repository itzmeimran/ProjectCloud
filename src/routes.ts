import type { NativeStackScreenProps } from "@react-navigation/native-stack";
export type Tab =
  "Home" | "Files" | "Photos" | "Shared" | "Profile" | "Favorites";
export type Routes = {
  Access: {
    flow?: "register" | "recover" | "login";
    mode:
      | "Introduction"
      | "Email verification"
      | "Quick unlock"
      | "Account created"
      | "Welcome"
      | "Sign in"
      | "Register"
      | "Forgot password"
      | "Reset password"
      | "Verify";
  };
  Workspace: {
    tab: Tab;
    folder?: string;
    search?: boolean;
    category?: import("./library/model").Kind;
  };
  Preview: { id: string };
  Billing: { gb: number };
  Utility: {
    page:
      | "Transfers"
      | "Trash"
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
