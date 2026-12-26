import type { Routes } from "../routes";

type Destination = "Files" | "Favorites" | "Shared" | Routes["Utility"]["page"];
type Question = [question: string, answer: string, destination: Destination];
type Topic = {
  title: string;
  icon: "files" | "backup" | "sharing" | "storage" | "security";
  questions: Question[];
};

const topics: Topic[] = [
  {
    title: "Files and transfers", icon: "files",
    questions: [
      ["How do I upload files or folders?",
        "Open the destination folder in Files. Tap + and choose Upload files, Photos and videos, or Upload a folder. For a new folder, choose Create folder first.", "Files"],
      ["Why is my upload queued?",
        "Queued means your upload is waiting to start. Check your connection and whether Wi-Fi only is on in Backup. If other uploads are running, yours may be waiting for a free slot. Open Transfers to see its status.", "Transfers"],
      ["How do I resume or retry an upload?",
        "Open Transfers and find the upload. Tap Resume for a paused transfer or Retry for a failed one. If it fails again, check that the original file is still on your device and that you have enough cloud storage.", "Transfers"],
      ["Does removing a favorite delete the file?",
        "No. Tap the filled heart to remove a file or folder from Favorites. The original stays in Files. Tap the heart again in list view to add it back.", "Favorites"],
    ],
  },
  {
    title: "Backup and mobile data", icon: "backup",
    questions: [
      ["How do I back up my camera photos?",
        "In Backup, turn on Camera folder only, then enable Automatic backup. Allow photo access when prompted. Turn off Back up videos if you only want photos.", "Automatic backup"],
      ["Why are some photos missing?",
        "Check whether Camera folder only excludes the folder you need. If Android has granted limited access, tap Photo and video access in Backup to review your selection. Check Transfers for pending uploads.", "Automatic backup"],
      ["How do I avoid mobile data charges?",
        "Turn on Wi-Fi only in Backup. This also turns off combined uploads. On supported devices, combined uploads can use mobile data while you’re connected to Wi-Fi.", "Automatic backup"],
      ["How do I turn on upload notifications?",
        "Enable Upload notifications in Notification preferences. On Android, open the app settings there and make sure the system also allows notifications.", "Notification preferences"],
    ],
  },
  {
    title: "Sharing and permissions", icon: "sharing",
    questions: [
      ["Where is my recipient code?",
        "Open Shared files and tap Copy beside My recipient code. Send it to the person sharing with you. They only need this code, never your password or sign-in verification code.", "Shared"],
      ["How do I share a file or folder?",
        "In Files, open the item’s three-dot menu and choose Share and manage access. Enter the other person’s recipient code, tap Find recipient, check the permissions and tap Save access.", "Files"],
      ["How do I stop sharing?",
        "In Shared files, choose By me. Open Manage access for the item and select Remove recipient. For inherited access, change the parent folder’s permissions. Copies already saved by the recipient will remain.", "Shared"],
    ],
  },
  {
    title: "Storage and recovery", icon: "storage",
    questions: [
      ["What’s using my storage?",
        "Open Storage to compare file categories and review cleanup suggestions. Check large files and possible duplicates before removing anything.", "Storage"],
      ["Can I restore a deleted file?",
        "Open Trash, find the file and tap Restore. The countdown shows how long you have left. Items are scheduled for permanent deletion 30 days after they enter Trash.", "Trash"],
      ["When does Trash free up space?",
        "Items count toward storage until you clear them or the 30-day deadline passes. Cleared items move to central Trash and stop using your quota immediately. Only an administrator may be able to recover them before that deadline.", "Storage"],
    ],
  },
  {
    title: "Account and security", icon: "security",
    questions: [
      ["How do I change my password?",
        "Open Change password in Security and privacy. If you’re signed out and can’t remember your password, choose Forgot password on the sign-in screen.", "Change password"],
      ["What if I don’t recognize a device?",
        "Check Connected devices and Login activity in Security and privacy. Choose Sign out other sessions, change your password and enable two-factor authentication.", "Security"],
      ["How do I delete my account?",
        "Save any files you want to keep. In account settings, choose Request account deletion and confirm your identity. The service owner reviews your request before removal.", "Request account deletion"],
    ],
  },
];

export function findHelpTopics(query: string) {
  const normalize = (text: string) => text.toLowerCase().replace(/[-’']/g, "");
  const words = normalize(query.trim()).split(/\s+/);
  return topics.map(topic => ({
    ...topic,
    questions: topic.questions.filter(([question, answer]) => {
      const text = normalize([topic.title, question, answer].join(" "));
      return words.every(word => text.includes(word));
    }),
  })).filter(topic => topic.questions.length);
}
