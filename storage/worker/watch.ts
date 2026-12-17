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
  let failures = 0;
  const channel = client.channel(topic);
  channel.on("broadcast", { event: "staged" }, signal)
    .subscribe(status => { if (status === "SUBSCRIBED") signal(); });
  try {
    while (!stop?.aborted) {
      pending = false;
      let delay = 60000;
      try {
        const idle = await drain();
        failures = 0;
        if (!idle || pending || stop?.aborted) continue;
      } catch {
        if (stop?.aborted) break;
        failures++;
        if (failures >= 6) throw Error("Repeated verifier failures");
        delay = 2000 * 2 ** (failures - 1);
        console.error("Verifier retry in milliseconds", delay);
      }
      await new Promise<void>(resolve => {
        const timer = setTimeout(resolve, delay);
        wake = () => {
          if (failures && !stop?.aborted) return;
          clearTimeout(timer);
          resolve();
        };
      });
      wake = undefined;
    }
  } finally {
    stop?.removeEventListener("abort", signal);
    await client.removeChannel(channel);
    client.disconnect();
  }
}
