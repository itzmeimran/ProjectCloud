import assert from "node:assert/strict";
import { watchVerifier } from "../worker/watch.ts";

Deno.test("a staging broadcast wakes an idle verifier before the fallback scan", async () => {
  const fixture = new AbortController();
  const finished = new Error("fixture completed");
  let signalledAt = 0;
  let latency = 0;
  let socket: WebSocket | undefined;
  const server = Deno.serve({ hostname: "127.0.0.1", port: 0, signal: fixture.signal, onListen() {} }, request => {
    const upgrade = Deno.upgradeWebSocket(request);
    socket = upgrade.socket;
    socket.onmessage = ({ data }) => {
      const [join, ref, topic, event] = JSON.parse(data);
      socket!.send(JSON.stringify([join, ref, topic, "phx_reply", { status: "ok", response: {} }]));
      if (event === "phx_join") setTimeout(() => {
        signalledAt = performance.now();
        socket!.send(JSON.stringify([join, null, topic, "broadcast", { event: "staged", payload: {}, type: "broadcast" }]));
      }, 50);
    };
    return upgrade.response;
  });
  try {
    await assert.rejects(watchVerifier("ws://127.0.0.1:" + server.addr.port, "fixture-key", "fixture-topic", async () => {
      if (signalledAt) {
        latency = performance.now() - signalledAt;
        throw finished;
      }
      return true;
    }), e => e === finished);
    assert.ok(latency < 1000, "signal delivery to claim took " + latency + " ms");
    console.log("Local signal-to-claim latency:", Math.round(latency), "ms");
  } finally {
    socket?.close();
    fixture.abort();
    await server.finished;
  }
});
