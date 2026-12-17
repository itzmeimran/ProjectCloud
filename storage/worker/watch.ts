import { RealtimeClient } from "npm:@supabase/realtime-js@2.99.1";

export async function watchVerifier(endpoint: string, apiKey: string, topic: string,
  drain: () => Promise<boolean | undefined>, stop?: AbortSignal) {
  const client = new RealtimeClient(endpoint, { params: { apikey: apiKey } });
  let pending = false;
  let wake: (() => void) | undefined;
  function signal() {
    pending = true;
    wake?.();
  }
  stop?.addEventListener("abort", signal);
  const channel = client.channel(topic);
  channel.on("broadcast", { event: "staged" }, signal)
    .subscribe(status => { if (status === "SUBSCRIBED") signal(); });
  try {
    while (!stop?.aborted) {
      pending = false;
      const idle = await drain();
      if (!idle || pending || stop?.aborted) continue;
      await new Promise<void>(resolve => {
        const timer = setTimeout(resolve, 60000);
        wake = () => { clearTimeout(timer); resolve(); };
      });
      wake = undefined;
    }
  } finally {
    stop?.removeEventListener("abort", signal);
    await client.removeChannel(channel);
    client.disconnect();
  }
}
