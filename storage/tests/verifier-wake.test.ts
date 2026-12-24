import assert from "node:assert/strict";
import { idleDelay, watchVerifier } from "../worker/watch.ts";

Deno.test("idle retries back off only while connected", () => {
  assert.deepEqual([0,1,2,3,40].map(n=>idleDelay(n,true)),[60000,120000,240000,300000,300000]);
  assert.equal(idleDelay(40,false),60000);
});

Deno.test("a staging broadcast wakes an idle verifier before the fallback scan", async () => {
  const fixture = new AbortController();
  const stop = new AbortController();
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
    await watchVerifier("ws://127.0.0.1:" + server.addr.port, "fixture-key", "fixture-topic", async () => {
      if (signalledAt) {
        latency = performance.now() - signalledAt;
        stop.abort();
      }
      return true;
    }, stop.signal);
    assert.ok(latency < 1000, "signal delivery to claim took " + latency + " ms");
    console.log("Local signal-to-claim latency:", Math.round(latency), "ms");
  } finally {
    socket?.close();
    fixture.abort();
    await server.finished;
  }
});

Deno.test("a failed drain backs off and shutdown prevents further claims", async () => {
  const stop = new AbortController();
  const server = Deno.serve({ hostname: "127.0.0.1", port: 0, signal: stop.signal, onListen() {} },
    () => new Response(null, {status: 503}));
  let attempts = 0;
  const start = performance.now();
  await watchVerifier("ws://127.0.0.1:" + server.addr.port, "fixture", "fixture", async () => {
    if (++attempts === 1) throw Error("offline");
    stop.abort();
    return true;
  }, stop.signal);
  await server.finished;
  assert.equal(attempts, 2);
  assert.ok(performance.now() - start >= 1900);
});
