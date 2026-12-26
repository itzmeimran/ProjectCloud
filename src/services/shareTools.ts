import { api } from "./supabase";

export type ShareOptions = {
  disappearing?: boolean;
  recipient_id: string;
  starts_at?: string;
  paused: boolean;
  duration_seconds?: number;
  view_limit?: number;
  views: number;
  allow_download: boolean;
  watermark: boolean;
  alerts: boolean;
  note?: string;
};
export type ShareFlag = {
  views?: number;
  item_id: string;
  recipient_id: string;
  restricted: boolean;
  password: boolean;
  once_only: boolean;
  watching: boolean;
  opened: boolean;
  expires_at?: string;
  paused: boolean;
  starts_at?: string;
  view_limit?: number;
  duration_seconds?: number;
  watermark?: boolean;
};
export async function shareTool<T = boolean>(
  op: string,
  resource?: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  const { data, error } = await api.rpc("cloud_share_tools", { op, resource: resource ?? null, args });
  if (error) throw Error(error.message);
  return data as T;
}
export async function shareFlags(ids: string[]) {
  return ids.length ? shareTool<ShareFlag[]>("flags", undefined, { ids }) : [];
}
export function durationText(seconds: number) {
  return seconds % 60 ? seconds + " sec" : seconds / 60 + " min";
}
export function viewPrompt(name: string, options?: ShareOptions) {
  const remaining = options?.view_limit ? Math.max(0, options.view_limit - options.views) : 1;
  if (remaining === 1) return `Opening ${name} uses your last view. You can’t reopen it after closing.`;
  return `You have ${remaining} views left. Opening ${name} uses one view.`;
}
export function restrictExport(options?: ShareOptions) {
  return (
    !!options &&
    (!options.allow_download || !!options.view_limit || !!options.duration_seconds || options.watermark)
  );
}
