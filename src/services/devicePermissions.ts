import AsyncStorage from "@react-native-async-storage/async-storage";
import { PermissionsAndroid, Platform } from "react-native";

export async function mediaPermissions(videos: boolean, request = false) {
  const p = PermissionsAndroid.PERMISSIONS;
  const version = Number(Platform.Version);
  const permissions = version < 33 ? [p.READ_EXTERNAL_STORAGE]
    : videos ? [p.READ_MEDIA_IMAGES, p.READ_MEDIA_VIDEO] : [p.READ_MEDIA_IMAGES];
  const selected = p.READ_MEDIA_VISUAL_USER_SELECTED;
  if (request) await PermissionsAndroid.requestMultiple(version >= 34 ? [...permissions, selected] : permissions);
  const grants = await Promise.all(permissions.map(permission => PermissionsAndroid.check(permission)));
  const partial = version >= 34 && await PermissionsAndroid.check(selected);
  return {
    images: grants[0] || partial,
    video: videos && ((grants[1] ?? grants[0]) || partial),
    limited: !grants.every(Boolean),
  };
}

const promptKey = "projectcloud.initialPermissions.v1";
let initialRequest: Promise<void> | undefined;

async function promptOnce() {
  if (Platform.OS !== "android" || await AsyncStorage.getItem(promptKey)) return;
  if (Platform.Version >= 33) {
    const permission = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;
    if (!await PermissionsAndroid.check(permission)) await PermissionsAndroid.request(permission);
  }
  const access = await mediaPermissions(true);
  if (!access.images && !access.video) await mediaPermissions(true, true);
  await AsyncStorage.setItem(promptKey, "done");
}

export function requestInitialPermissions() {
  return initialRequest ??= promptOnce();
}
