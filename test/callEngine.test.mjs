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
  const engine = new CallEngine({ apiBase: "https://example.test", WebSocketImpl: class {} });
  engine.ws = socket;
  engine.pc = pc;
  engine.role = "caller";
  engine.audioCfg = {
    fmtp: "minptime=20;useinbandfec=1;usedtx=1;maxaveragebitrate=24000",
    ptime: 20,
  };
  engine.state.phase = "active";

  engine._onMessage(JSON.stringify({ t: "renegotiate" }));
  await new Promise((resolve) => setImmediate(resolve));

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
