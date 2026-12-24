import { RealtimeClient } from "npm:@supabase/realtime-js@2.99.1";

export function idleDelay(emptyScans: number, connected: boolean) {
  return connected ? Math.min(300000, 60000 * 2 ** Math.min(emptyScans, 3)) : 60000;
}

export async function watchVerifier(endpoint: string, apiKey: string, topic: string,
  drain: () => Promise<boolean | undefined>, stop?: AbortSignal) {
  const client = new RealtimeClient(endpoint, { params: { apikey: apiKey } });
  let pending = false;
  let emptyScans = 0;
  let connected = false;
  let wake: (() => void) | undefined;
  function signal() {
    emptyScans = 0;
    pending = true;
    wake?.();
  }
  stop?.addEventListener("abort", signal);
  let failures = 0;
  const channel = client.channel(topic);
  channel.on("broadcast", { event: "staged" }, signal)
    .subscribe(status => {
      const wasConnected = connected;
      connected = status === "SUBSCRIBED";
      if (connected || wasConnected) signal();
    });
  try {
    while (!stop?.aborted) {
      pending = false;
      let delay = 60000;
      try {
        const idle = await drain();
        failures = 0;
        if (!idle || pending || stop?.aborted) {
          emptyScans = 0;
          continue;
        }
        delay = idleDelay(emptyScans++, connected);
      } catch {
        if (stop?.aborted) break;
        failures++;
        emptyScans = 0;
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
    // Removing the last channel disconnects it. Let the SDK's 100 ms
    // close fallback settle before returning to a restarting supervisor.
    for (let i=0; i<15 && client.isDisconnecting(); i++)
      await new Promise(resolve => setTimeout(resolve,10));
  }
}
