import { RealtimeClient } from "npm:@supabase/realtime-js@2.99.1";

export async function watchVerifier(endpoint: string, apiKey: string, topic: string,
  drain: () => Promise<boolean | undefined>) {
  const client = new RealtimeClient(endpoint, { params: { apikey: apiKey } });
  let pending = false;
  let wake: (() => void) | undefined;
  function signal() {
    pending = true;
    wake?.();
  }
  const channel = client.channel(topic);
  channel.on("broadcast", { event: "staged" }, signal)
    .subscribe(status => { if (status === "SUBSCRIBED") signal(); });
  try {
    while (true) {
      pending = false;
      const idle = await drain();
      if (!idle || pending) continue;
      await new Promise<void>(resolve => {
        const timer = setTimeout(resolve, 60000);
        wake = () => { clearTimeout(timer); resolve(); };
      });
      wake = undefined;
    }
  } finally {
    await client.removeChannel(channel);
    client.disconnect();
  }
}
