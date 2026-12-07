import assert from "node:assert/strict";
import test from "node:test";
import { CallEngine } from "../src/components/couple/call/callEngine.js";

test("renegotiation restarts ICE and sends a fresh offer", async () => {
  const sent = [];
  let offerOptions;
  const socket = {
    readyState: 1,
    send(message) {
      sent.push(JSON.parse(message));
    },
  };
  const pc = {
    iceGatheringState: "complete",
    async createOffer(options) {
      offerOptions = options;
      return {
        type: "offer",
        sdp: "v=0\r\na=rtpmap:111 opus/48000/2\r\n",
      };
    },
    async setLocalDescription(description) {
      this.localDescription = description;
    },
  };
  const engine = new CallEngine({
    apiBase: "https://example.test",
    WebSocketImpl: class {},
    fetchImpl: async () => ({ ok: true, json: async () => ({ ice: [], audio: null }) }),
  });
  engine.ws = socket;
  engine.pc = pc;
  engine.role = "caller";
  engine.audioCfg = {
    fmtp: "minptime=20;useinbandfec=1;usedtx=1;maxaveragebitrate=24000",
    ptime: 20,
  };
  engine.state.phase = "active";

  engine._onMessage(JSON.stringify({ t: "renegotiate" }));
  await new Promise((resolve) => setTimeout(resolve, 10));

  assert.deepEqual(offerOptions, { iceRestart: true });
  assert.deepEqual(sent[0], {
    t: "sdp",
    d: { type: "offer", sdp: pc.localDescription.sdp },
  });
  assert.match(pc.localDescription.sdp, /a=ptime:20/);
});

test("foreground resume checks a live call signaling socket once", () => {
  const sent = [];
  const engine = new CallEngine({ apiBase: "https://example.test", WebSocketImpl: class {} });
  engine.ws = {
    readyState: 1,
    send(message) {
      sent.push(JSON.parse(message));
    },
    close() {
      throw new Error("healthy socket should not close");
    },
  };
  engine.wsReady = true;
  engine.wanted = true;
  engine.state.phase = "active";

  engine.onAppForeground();
  assert.deepEqual(sent, [{ t: "ping" }]);
  assert.ok(engine._t.pong);
  engine._onMessage(JSON.stringify({ t: "pong" }));
  assert.equal(engine._t.pong, null);
});

test("speaker routing disables proximity and restores it for earpiece mode", () => {
  const calls = [];
  const engine = new CallEngine({
    apiBase: "https://example.test",
    WebSocketImpl: class {},
    incall: {
      setForceSpeakerphoneOn(enabled) {
        calls.push(["speaker", enabled]);
      },
      stopProximitySensor() {
        calls.push(["proximity", false]);
      },
      startProximitySensor() {
        calls.push(["proximity", true]);
      },
    },
  });

  engine.toggleSpeaker();
  engine.toggleSpeaker();

  assert.deepEqual(calls, [
    ["speaker", true],
    ["proximity", false],
    ["speaker", false],
    ["proximity", true],
  ]);
});

test("CallKit starts before the mic, reports connected, and ends with the call", async () => {
  const calls = [];
  const callKit = {
    async start(name) { calls.push(["start", name]); return true; },
    async connected() { calls.push(["connected"]); },
    async end() { calls.push(["end"]); },
    async setMuted(m) { calls.push(["muted", m]); },
  };
  const track = { kind: "audio", enabled: true, stop() {} };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  class FakePc {
    constructor() { this.listeners = {}; this.iceGatheringState = "complete"; this.connectionState = "new"; }
    addTrack() {}
    addEventListener(n, f) { this.listeners[n] = f; }
    async createOffer() { return { type: "offer", sdp: "v=0\r\n" }; }
    async setLocalDescription(d) { this.localDescription = d; }
    close() {}
  }
  const engine = new CallEngine({
    apiBase: "https://example.test",
    WebSocketImpl: class {},
    fetchImpl: async () => ({ ok: true, json: async () => ({ ice: [], audio: null }) }),
    callKit,
    rtc: {
      RTCPeerConnection: FakePc,
      mediaDevices: { async getUserMedia() { calls.push(["mic"]); return stream; } },
    },
  });
  engine.ws = { readyState: 1, send() {} };
  engine.role = "caller";
  engine.state = { ...engine.state, phase: "connecting", partner: "Bé" };

  await engine._beginMedia();
  assert.deepEqual(calls.slice(0, 2), [["start", "Bé"], ["mic"]]);

  engine.pc.connectionState = "connected";
  engine.pc.listeners.connectionstatechange();
  assert.deepEqual(calls.at(-1), ["connected"]);

  engine.toggleMute();
  assert.deepEqual(calls.at(-1), ["muted", true]);

  engine.hangup();
  assert.deepEqual(calls.at(-1), ["end"]);
});

function activeEngine(role, extra = {}) {
  const sent = [];
  const engine = new CallEngine({
    apiBase: "https://example.test",
    WebSocketImpl: class {},
    fetchImpl: async () => ({ ok: true, json: async () => ({ ice: [{ urls: ["turn:new"] }], audio: null }) }),
    ...extra,
  });
  engine.ws = { readyState: 1, send: (m) => sent.push(JSON.parse(m)) };
  engine.wsReady = true;
  engine.role = role;
  engine.state = { ...engine.state, phase: "active", startedAt: Date.now() };
  const pc = {
    connectionState: "connected",
    iceGatheringState: "complete",
    configs: [],
    setConfiguration(c) { this.configs.push(c); },
    async createOffer(o) { this.offerOpts = o; return { type: "offer", sdp: "v=0\r\n" }; },
    async setLocalDescription(d) { this.localDescription = d; },
    close() {},
  };
  engine.pc = pc;
  return { engine, sent, pc };
}

test("ICE failed during a call restarts ICE with fresh TURN instead of hanging up", async () => {
  const { engine, sent, pc } = activeEngine("caller");
  pc.connectionState = "failed";
  engine._onPcState(engine.gen);
  await new Promise((r) => setTimeout(r, 10));

  assert.equal(engine.state.phase, "active");
  assert.deepEqual(pc.offerOpts, { iceRestart: true });
  assert.deepEqual(pc.configs[0].iceServers, [{ urls: ["turn:new"] }]);
  assert.equal(sent.at(-1).t, "sdp");
  assert.ok(engine._t.disc, "grace timer armed so the call still ends if recovery never succeeds");

  pc.connectionState = "connected";
  engine._onPcState(engine.gen);
  assert.equal(engine._t.disc, null);
  assert.equal(engine.state.note, "");
  engine.hangup();
});

test("callee asks the server for a restart when ICE fails", () => {
  const { engine, sent, pc } = activeEngine("callee");
  pc.connectionState = "failed";
  engine._onPcState(engine.gen);
  assert.deepEqual(sent.at(-1), { t: "restart" });
  assert.equal(engine.state.phase, "active");
  engine.hangup();
});
