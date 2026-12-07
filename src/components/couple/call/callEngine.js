// =============================================================================
// callEngine — gọi thoại cặp đôi: báo hiệu qua WebSocket /ws/call + âm thanh WebRTC máy-sang-máy.
// Lớp JS thuần (không React) để test được; useCoupleCall.js chỉ bọc lại cho React.
//
// Tiết kiệm pin / nóng máy (khớp integrations/calls/CLIENT.md ở backend):
//   • chỉ âm thanh, Opus ~24 kbps + DTX + gói 20 ms (lấy từ /api/call/config), ICE KHÔNG trickle
//   • state chỉ đổi khi chuyển trạng thái / bật tắt mic-loa: KHÔNG có timer cập nhật mỗi giây, KHÔNG getStats()
//   • WebSocket đóng khi xuống nền nếu rảnh; trong cuộc gọi: ping 25 s/lần (heartbeat) + ping lúc quay lại foreground
//   • kết thúc là dọn sạch: pc.close(), dừng track, InCallManager.stop(), xoá mọi timer
// =============================================================================

const FALLBACK_AUDIO = {
  fmtp: "minptime=20;useinbandfec=1;usedtx=1;stereo=0;sprop-stereo=0;maxaveragebitrate=24000;maxplaybackrate=48000",
  ptime: 20,
};
const MAX_BITRATE = 24000;
const ICE_WAIT_MS = 2000; // đợi gom candidate tối đa ngần này rồi gửi sdp
const CONNECT_TIMEOUT_MS = 30000; // nghe máy rồi mà không nối được âm thanh -> bỏ
const DISCONNECT_GRACE_MS = 30000; // chờ ICE và signaling khôi phục sau khi đổi mạng / app về foreground
const RESTART_AFTER_MS = 3000; // ICE "disconnected" lâu hơn ngần này -> chủ động ICE restart (thường tự hồi trong 1-2 s)
const RESTART_GAP_MS = 5000; // không restart dồn dập khi mạng chập chờn
const WS_READY_MS = 6000;
const PONG_TIMEOUT_MS = 5000;
const HEARTBEAT_MS = 25000; // ping định kỳ trong cuộc gọi để proxy/server không đóng WebSocket rảnh khi app ở nền
const HEARTBEAT_PONG_MS = 10000;
const ENDED_SHOW_MS = 5000; // hiện chữ "Đã kết thúc..." rồi về idle
const RING_HAPTIC_MS = 1600;

export const IDLE = { phase: "idle", partner: "", muted: false, speaker: false, startedAt: 0, note: "" };

// Đặt tham số Opus + ptime vào SDP của CHÍNH MÌNH (DTX/ptime là mong muốn của bên nhận nên offer và answer đều phải chỉnh).
export function tuneSdp(sdp, audio) {
  if (!sdp) return sdp;
  const a = audio || FALLBACK_AUDIO;
  const m = /a=rtpmap:(\d+) opus\/48000\/2/.exec(sdp);
  if (!m) return sdp;
  const pt = m[1];
  const fmtp = new RegExp(`a=fmtp:${pt} [^\\r\\n]*`);
  let out = fmtp.test(sdp) ? sdp.replace(fmtp, `a=fmtp:${pt} ${a.fmtp}`) : sdp.replace(m[0], `${m[0]}\r\na=fmtp:${pt} ${a.fmtp}`);
  if (a.ptime && !/a=ptime:/.test(out)) out = out.replace(new RegExp(`(a=fmtp:${pt} [^\\r\\n]*)`), `$1\r\na=ptime:${a.ptime}`);
  return out;
}

const waitIce = (pc, ms) =>
  new Promise((resolve) => {
    if (pc.iceGatheringState === "complete") return resolve();
    let t = null;
    const done = () => {
      clearTimeout(t);
      pc.removeEventListener?.("icegatheringstatechange", onChange);
      resolve();
    };
    const onChange = () => {
      if (pc.iceGatheringState === "complete") done();
    };
    pc.addEventListener("icegatheringstatechange", onChange);
    t = setTimeout(done, ms);
    return undefined;
  });

export class CallEngine {
  // deps: { apiBase, getToken(), rtc, incall, callKit?, haptics?, WebSocketImpl?, fetchImpl?, onChange(state) }
  //   callKit (iOS): { start(name), connected(), end(), setMuted(m) } — báo iOS đang có cuộc gọi để giữ mic/âm thanh khi ra nền
  constructor(deps) {
    this.d = deps;
    this.rtc = deps.rtc || null; // { RTCPeerConnection, RTCSessionDescription, mediaDevices } hoặc null nếu thư viện chưa có
    this.incall = deps.incall || null;
    this.WS = deps.WebSocketImpl || (typeof WebSocket !== "undefined" ? WebSocket : null);
    this.fetch = deps.fetchImpl || (typeof fetch !== "undefined" ? fetch : null);
    this.state = { ...IDLE };
    this.ws = null;
    this.wsReady = false;
    this._ready = null;
    this._resolveReady = null;
    this.wanted = false; // hook muốn giữ WebSocket mở (foreground + đã liên kết)
    this.retries = 0;
    this._retryT = null;
    this.gen = 0; // tăng mỗi cuộc gọi mới / kết thúc -> bỏ kết quả await của cuộc gọi cũ
    this.role = null;
    this.pc = null;
    this._renegotiating = false;
    this._lastRestart = 0;
    this.stream = null;
    this.offer = null;
    this._cfg = null;
    this._cfgP = null;
    this._t = {}; // timer của cuộc gọi hiện tại
  }

  get available() {
    return !!(this.rtc && this.WS);
  }

  _set(p) {
    this.state = { ...this.state, ...p };
    this.d.onChange?.(this.state);
  }

  // ── WebSocket ─────────────────────────────────────────────────────────────
  setWanted(on) {
    this.wanted = !!on;
    if (!this.wanted) {
      clearTimeout(this._retryT);
      if (this.state.phase === "idle") this._closeWs();
    } else if (!this.ws) {
      this.connect();
    }
  }

  connect() {
    const token = this.d.getToken?.();
    if (!token || !this.WS) return Promise.resolve(false);
    if (this.ws && this.ws.readyState <= 1) return this.wsReady ? Promise.resolve(true) : this._ready;
    const ws = new this.WS(`${this.d.apiBase.replace(/^http/i, "ws")}/ws/call`);
    this.ws = ws;
    this.wsReady = false;
    this._ready = new Promise((resolve) => {
      this._resolveReady = resolve;
      setTimeout(() => resolve(false), WS_READY_MS);
    });
    const ready = this._ready;
    ws.onopen = () => ws.send(JSON.stringify({ t: "auth", token }));
    ws.onmessage = (e) => this._onMessage(e.data);
    ws.onerror = () => {};
    ws.onclose = () => {
      if (this.ws !== ws) return; // đã bị thay bằng kết nối mới
      this.ws = null;
      this.wsReady = false;
      clearTimeout(this._t.pong);
      this._t.pong = null;
      this._resolveReady?.(false);
      this._onWsClosed();
    };
    return ready;
  }

  reset() { // token đổi: bỏ kết nối cũ (chỉ khi không đang gọi)
    this.retries = 0;
    this._closeWs();
  }

  _closeWs() {
    const ws = this.ws;
    this.ws = null;
    this.wsReady = false;
    if (ws) {
      ws.onclose = null;
      ws.onmessage = null;
      try { ws.close(); } catch { /* đã đóng */ }
    }
  }

  _onWsClosed() {
    const ph = this.state.phase;
    if (ph === "calling" || ph === "ringing" || ph === "connecting") {
      this._finish("Mất kết nối máy chủ");
      return;
    }
    if (!this.wanted) return;
    if (this.retries >= 5) return; // thôi, hook sẽ thử lại khi app về foreground
    const wait = Math.min(3000 * 2 ** this.retries, 30000);
    this.retries += 1;
    clearTimeout(this._retryT);
    this._retryT = setTimeout(() => this.wanted && this.connect(), wait);
  }

  _send(o) {
    if (this.ws && this.ws.readyState === 1) {
      this.ws.send(JSON.stringify(o));
      return true;
    }
    return false;
  }

  onAppForeground() {
    // Timer disconnect có thể bị iOS đóng băng lúc app ngủ rồi bắn ngay khi thức dậy -> cho ICE một lượt chờ mới.
    const pcState = this.pc?.connectionState;
    if (this.state.phase === "active" && (pcState === "disconnected" || pcState === "failed")) {
      clearTimeout(this._t.disc);
      this._t.disc = null;
      this._armLost(this.gen, pcState);
      this._recover();
    }
    if (!this.wanted) return;
    if (this.state.phase !== "active") {
      if (!this.ws) this.connect();
      return;
    }
    const ws = this.ws;
    if (!ws || ws.readyState !== 1 || !this.wsReady) {
      if (!ws || ws.readyState > 1) this.connect();
      return;
    }
    if (!this._send({ t: "ping" })) return;
    clearTimeout(this._t.pong);
    this._t.pong = setTimeout(() => {
      this._t.pong = null;
      if (this.ws === ws && this.wsReady) ws.close();
    }, PONG_TIMEOUT_MS);
  }

  dispose() {
    this.wanted = false;
    clearTimeout(this._retryT);
    if (this.state.phase !== "idle") this._finish("", this.state.phase === "calling" ? "cancel" : this.state.phase === "ringing" ? "decline" : "end", true);
    this._closeWs();
  }

  // ── cấu hình ICE (tải sớm, bỏ sau mỗi cuộc gọi vì TURN cấp tài khoản tạm) ──
  _config() {
    if (this._cfgP) return this._cfgP;
    this._cfgP = (async () => {
      const r = await this.fetch(`${this.d.apiBase}/api/call/config`, { headers: { Authorization: `Bearer ${this.d.getToken?.()}` } });
      if (!r.ok) throw new Error("config");
      return r.json();
    })();
    this._cfgP.catch(() => { this._cfgP = null; });
    return this._cfgP;
  }

  // ── người dùng thao tác ──────────────────────────────────────────────────
  async start() {
    if (this.state.phase !== "idle" && this.state.phase !== "ended") return;
    clearTimeout(this._t.end);
    if (!this.available) {
      this._flash("Thiết bị chưa hỗ trợ gọi");
      return;
    }
    const gen = ++this.gen;
    this.role = "caller";
    this._set({ ...IDLE, phase: "calling", note: "Đang kết nối…" });
    const [ok] = await Promise.all([this.connect(), this._config().catch(() => null)]);
    if (gen !== this.gen) return;
    if (!ok || !this._send({ t: "invite" })) this._finish("Không kết nối được máy chủ");
  }

  accept() {
    if (this.state.phase !== "ringing") return;
    this._stopRing();
    this.role = "callee";
    this._set({ phase: "connecting", note: "Đang kết nối…" });
    this._send({ t: "accept" });
    this._armConnectTimeout();
  }

  hangup() {
    const ph = this.state.phase;
    if (ph === "idle" || ph === "ended") return;
    const msg = ph === "calling" ? "cancel" : ph === "ringing" ? "decline" : "end";
    this._finish(ph === "active" ? "Đã kết thúc" : "", msg);
  }

  toggleMute() {
    const muted = !this.state.muted;
    this.stream?.getAudioTracks?.().forEach((t) => { t.enabled = !muted; }); // enabled=false: không tạo lại track, có DTX nên gần như không gửi gói
    try { this.d.callKit?.setMuted?.(muted)?.catch?.(() => {}); } catch { /* bỏ qua */ }
    this._set({ muted });
  }

  toggleSpeaker() {
    const speaker = !this.state.speaker;
    try {
      this.incall?.setForceSpeakerphoneOn?.(speaker);
      if (speaker) this.incall?.stopProximitySensor?.();
      else this.incall?.startProximitySensor?.();
    } catch { /* bỏ qua */ }
    this._set({ speaker });
  }

  // ── tin từ server ────────────────────────────────────────────────────────
  _onMessage(raw) {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    const ph = this.state.phase;
    switch (m.t) {
      case "ready":
        this.wsReady = true;
        this.retries = 0;
        this._resolveReady?.(true);
        if (m.partner && ph === "idle") this._set({ partner: m.partner });
        break;
      case "incoming":
        if (ph !== "idle" && ph !== "ended") return;
        clearTimeout(this._t.end);
        this.gen += 1;
        this.role = "callee";
        this._set({ ...IDLE, phase: "ringing", partner: m.from || this.state.partner, note: "" });
        this._send({ t: "ack" });
        this._config().catch(() => null); // tải sẵn cấu hình ICE để nghe máy là nối ngay
        this._startRing();
        break;
      case "ringing":
        if (ph === "calling") this._set({ note: "Đang đổ chuông…" });
        break;
      case "accepted":
        if (ph === "calling") {
          this._set({ phase: "connecting", note: "Đang kết nối…" });
          this._armConnectTimeout();
          this._beginMedia();
        } else if (ph === "connecting" && this.role === "callee") this._beginMedia();
        break;
      case "sdp":
        this._onSdp(m.d);
        break;
      case "declined": this._finish("Người kia từ chối"); break;
      case "cancelled": this._finish("Cuộc gọi đã huỷ"); break;
      case "noanswer": this._finish("Không có người nghe máy"); break;
      case "busy": this._finish("Người kia đang bận"); break;
      case "ended": this._finish(this._why(m.why ? `Đã kết thúc: server ${m.why}` : "Đã kết thúc: bên kia ngắt")); break;
      case "err": this._finish(m.m === "not_linked" ? "Chưa liên kết cặp đôi" : m.m === "rate" ? "Gọi liên tục quá nhanh, thử lại sau" : "Có lỗi, thử lại nhé"); break;
      case "peer_off": if (ph === "active") this._set({ note: "Người kia mất kết nối…" }); break;
      case "peer_on": if (ph === "active") this._set({ note: "" }); break;
      case "resume":
        if (ph === "active") this._set({ note: "" });
        break;
      case "pong":
        clearTimeout(this._t.pong);
        this._t.pong = null;
        break;
      case "renegotiate":
        if (ph === "active" && this.role === "caller") this._renegotiate();
        break;
      default: break; // ice (không dùng trickle)
    }
  }

  async _onSdp(d) {
    if (!d || !d.type) return;
    if (this.role === "callee" && d.type === "offer") {
      this.offer = d;
      if (this.pc) {
        if (this.state.phase === "active") await this._refreshIce(this.pc); // offer ICE restart: lấy TURN mới cho phía mình
        await this._answer(this.gen);
      }
    } else if (this.role === "caller" && d.type === "answer" && this.pc) {
      const gen = this.gen;
      try {
        await this.pc.setRemoteDescription(new this.rtc.RTCSessionDescription(d));
      } catch {
        if (gen === this.gen) this._finish("Không bắt đầu được cuộc gọi", "end");
      }
    }
  }

  async _renegotiate() {
    const pc = this.pc;
    const gen = this.gen;
    if (!pc || this._renegotiating || this.role !== "caller" || this.state.phase !== "active") return;
    this._renegotiating = true;
    this._lastRestart = Date.now();
    this._set({ note: "Đang khôi phục kết nối…" });
    try {
      await this._refreshIce(pc);
      if (gen !== this.gen || pc !== this.pc) return;
      const offer = await pc.createOffer({ iceRestart: true });
      if (gen !== this.gen || pc !== this.pc) return;
      await pc.setLocalDescription({ type: "offer", sdp: tuneSdp(offer.sdp, this.audioCfg) });
      await waitIce(pc, ICE_WAIT_MS);
      if (gen !== this.gen || pc !== this.pc) return;
      if (!this._send({ t: "sdp", d: { type: "offer", sdp: pc.localDescription.sdp } })) {
        throw new Error("Signaling disconnected");
      }
    } catch {
      if (gen === this.gen) this._set({ note: "Đang khôi phục kết nối…" });
    } finally {
      this._renegotiating = false;
    }
  }

  // Lấy tài khoản TURN mới trước khi ICE restart (tài khoản cũ có thể đã hết hạn sau cuộc gọi dài).
  async _refreshIce(pc) {
    try {
      this._cfgP = null;
      // tối đa 3 s: vừa đổi mạng thì HTTP có thể treo lâu, không để nó chặn việc khôi phục
      const cfg = await Promise.race([this._config(), new Promise((r) => setTimeout(() => r(null), 3000))]);
      if (pc === this.pc && cfg?.ice) pc.setConfiguration?.({ iceServers: cfg.ice, ...(cfg.pc || {}) });
    } catch { /* mạng chưa có: dùng cấu hình cũ */ }
  }

  // Khôi phục WebRTC: người gọi tự ICE restart, người nghe nhờ server báo người gọi.
  _recover() {
    if (this.state.phase !== "active" || !this.pc || this.pc.connectionState === "connected") return;
    const wait = RESTART_GAP_MS - (Date.now() - this._lastRestart);
    if (wait > 0) { // vừa thử xong: hẹn thử lại thay vì bỏ qua
      const gen = this.gen;
      clearTimeout(this._t.restart);
      this._t.restart = setTimeout(() => gen === this.gen && this._recover(), wait);
      return;
    }
    if (this.role === "caller") {
      this._renegotiate();
    } else if (this._send({ t: "restart" })) {
      this._lastRestart = Date.now();
      this._set({ note: "Đang khôi phục kết nối…" });
    }
  }

  // Hết DISCONNECT_GRACE_MS mà chưa nối lại thì mới kết thúc.
  _armLost(gen, why) {
    if (this._t.disc) return;
    this._t.disc = setTimeout(() => gen === this.gen && this._finish(this._why(`Mất kết nối: ICE ${why} quá hạn`), "end"), DISCONNECT_GRACE_MS);
  }

  // ── âm thanh ─────────────────────────────────────────────────────────────
  async _beginMedia() {
    const gen = this.gen;
    try {
      // CallKit trước tiên: iOS coi đây là cuộc gọi thật -> mic không bị cắt khi ra nền, game/app khác không giành được âm thanh.
      try { await this.d.callKit?.start?.(this.state.partner || ""); } catch { /* không có CallKit: vẫn gọi được khi app mở */ }
      if (gen !== this.gen) return;
      try { this.incall?.start?.({ media: "audio" }); this.incall?.setForceSpeakerphoneOn?.(this.state.speaker); this.incall?.setKeepScreenOn?.(false); } catch { /* bỏ qua */ }
      const cfg = await this._config();
      const stream = await this.rtc.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, // giữ AEC/NS/AGC: chạy bằng phần cứng iOS, tắt đi thì loa ngoài bị vọng
        video: false,
      });
      if (gen !== this.gen) { stream.getTracks().forEach((t) => t.stop()); return; }
      this.stream = stream;
      await this.d.foregroundCallService?.start?.();
      if (gen !== this.gen) return;
      if (this.state.muted) stream.getAudioTracks?.().forEach((t) => { t.enabled = false; });
      this.audioCfg = cfg.audio;
      const pc = new this.rtc.RTCPeerConnection({ iceServers: cfg.ice, ...(cfg.pc || {}) });
      this.pc = pc;
      stream.getTracks().forEach((t) => pc.addTrack(t, stream));
      pc.addEventListener("connectionstatechange", () => this._onPcState(gen));
      if (this.role === "caller") {
        const offer = await pc.createOffer({ offerToReceiveAudio: true });
        if (gen !== this.gen) return;
        await pc.setLocalDescription({ type: "offer", sdp: tuneSdp(offer.sdp, cfg.audio) });
        await waitIce(pc, ICE_WAIT_MS);
        if (gen !== this.gen) return;
        this._send({ t: "sdp", d: { type: "offer", sdp: pc.localDescription.sdp } });
      } else if (this.offer) {
        await this._answer(gen);
      }
    } catch (e) {
      if (gen === this.gen) this._finish(/permission|denied|NotAllowed/i.test(String(e?.message || e)) ? "Cần cấp quyền micro để gọi" : "Không bắt đầu được cuộc gọi", "end");
    }
  }

  async _answer(gen) {
    const pc = this.pc;
    const offer = this.offer;
    if (!pc || !offer) return;
    this.offer = null;
    try {
      await pc.setRemoteDescription(new this.rtc.RTCSessionDescription(offer));
      const ans = await pc.createAnswer();
      if (gen !== this.gen) return;
      await pc.setLocalDescription({ type: "answer", sdp: tuneSdp(ans.sdp, this.audioCfg) });
      await waitIce(pc, ICE_WAIT_MS);
      if (gen !== this.gen) return;
      this._send({ t: "sdp", d: { type: "answer", sdp: pc.localDescription.sdp } });
    } catch {
      if (gen === this.gen) this._finish("Không bắt đầu được cuộc gọi", "end");
    }
  }

  _onPcState(gen) {
    if (gen !== this.gen || !this.pc) return;
    const s = this.pc.connectionState;
    if (s === "connected") {
      clearTimeout(this._t.conn);
      clearTimeout(this._t.disc);
      clearTimeout(this._t.restart);
      this._t.disc = this._t.restart = null;
      if (this.state.phase === "active" && this.state.note) this._set({ note: "" }); // đã hồi sau ICE restart
      if (this.state.phase !== "active") {
        this._set({ phase: "active", startedAt: Date.now(), note: "" });
        try { this.d.callKit?.connected?.()?.catch?.(() => {}); } catch { /* bỏ qua */ }
      }
      this._capBitrate();
      this._startHeartbeat();
    } else if (s === "disconnected") {
      if (this.state.phase !== "active") return; // đang kết nối lần đầu: CONNECT_TIMEOUT lo
      this._armLost(gen, s);
      clearTimeout(this._t.restart);
      this._t.restart = setTimeout(() => gen === this.gen && this._recover(), RESTART_AFTER_MS);
    } else if (s === "failed") {
      if (this.state.phase !== "active") { this._finish("Không kết nối được âm thanh", "end"); return; }
      // Đổi Wi-Fi <-> 4G, máy bên kia bị treo vài giây...: thử ICE restart thay vì cúp ngay.
      this._armLost(gen, s);
      this._recover();
    } else if (s === "closed") {
      this._finish(this._why("Mất kết nối: ICE closed"), "end");
    }
  }

  // Heartbeat trong cuộc gọi: giữ WebSocket signaling sống khi app ở nền / màn hình tắt.
  // Không có pong -> đóng ws để _onWsClosed tự nối lại (cuộc gọi vẫn giữ vì âm thanh đi máy-sang-máy).
  _startHeartbeat() {
    clearInterval(this._t.hb);
    this._t.hb = setInterval(() => {
      if (this.state.phase !== "active") return;
      const ws = this.ws;
      if (!ws || ws.readyState !== 1 || !this.wsReady) return;
      if (!this._send({ t: "ping" })) return;
      if (this._t.pong) return; // đang chờ pong của lần trước
      this._t.pong = setTimeout(() => {
        this._t.pong = null;
        if (this.ws === ws && this.wsReady) ws.close();
      }, HEARTBEAT_PONG_MS);
    }, HEARTBEAT_MS);
  }

  _capBitrate() {
    try {
      const sender = this.pc.getSenders?.().find((x) => x.track && x.track.kind === "audio");
      if (!sender?.getParameters) return;
      const p = sender.getParameters();
      if (!p.encodings || !p.encodings.length) p.encodings = [{}];
      p.encodings[0].maxBitrate = MAX_BITRATE;
      sender.setParameters(p).catch(() => {});
    } catch { /* thư viện không hỗ trợ: bỏ qua, Opus đã bị giới hạn ở fmtp */ }
  }

  _armConnectTimeout() {
    clearTimeout(this._t.conn);
    const gen = this.gen;
    this._t.conn = setTimeout(() => gen === this.gen && this.state.phase !== "active" && this._finish("Không kết nối được âm thanh", "end"), CONNECT_TIMEOUT_MS);
  }

  // ── chuông (chỉ khi app đang mở; rung nhẹ, không phát nhạc nặng) ─────────
  _startRing() {
    this._stopRing();
    const buzz = () => { try { this.d.haptics?.(); } catch { /* bỏ qua */ } };
    buzz();
    this._t.ring = setInterval(buzz, RING_HAPTIC_MS);
    try { this.incall?.startRingtone?.("_DEFAULT_"); } catch { /* bỏ qua */ }
  }

  _stopRing() {
    clearInterval(this._t.ring);
    this._t.ring = null;
    try { this.incall?.stopRingtone?.(); } catch { /* bỏ qua */ }
  }

  // ── kết thúc: dọn sạch mọi thứ ───────────────────────────────────────────
  _flash(note) {
    this._set({ ...IDLE, phase: "ended", note });
    clearTimeout(this._t.end);
    this._t.end = setTimeout(() => { delete this._t.end; this._set({ ...IDLE }); }, ENDED_SHOW_MS);
  }

  // Gắn lý do + số giây đã nói vào dòng chữ kết thúc để biết chính xác vì sao cuộc gọi dừng.
  _why(txt) {
    const t0 = this.state.startedAt;
    return t0 ? `${txt} (${Math.round((Date.now() - t0) / 1000)}s)` : txt;
  }

  _finish(note, sendType, silent = false) {
    const ph = this.state.phase;
    if (ph === "idle" || ph === "ended") return;
    if (sendType) this._send({ t: sendType });
    this.gen += 1;
    this._stopRing();
    Object.values(this._t).forEach((h) => { clearTimeout(h); clearInterval(h); });
    this._t = {};
    try { this.stream?.getTracks().forEach((t) => t.stop()); } catch { /* bỏ qua */ }
    try { this.pc?.close(); } catch { /* bỏ qua */ }
    try { this.incall?.stop?.(); } catch { /* bỏ qua */ }
    try { this.d.callKit?.end?.()?.catch?.(() => {}); } catch { /* bỏ qua */ }
    try { this.d.foregroundCallService?.stop?.(); } catch { /* bỏ qua */ }
    this.stream = null;
    this.pc = null;
    this._renegotiating = false;
    this.offer = null;
    this.role = null;
    this._cfgP = null;
    if (this.d.keepWs && !this.d.keepWs()) { // gọi xong lúc app đang ở nền: đóng WebSocket ngay
      this.wanted = false;
      this._closeWs();
    }
    if (silent) {
      this.state = { ...IDLE, partner: this.state.partner };
      return;
    }
    const partner = this.state.partner;
    if (!note) {
      this._set({ ...IDLE, partner });
      return;
    }
    this._set({ ...IDLE, partner, phase: "ended", note });
    this._t.end = setTimeout(() => { delete this._t.end; this._set({ ...IDLE, partner }); }, ENDED_SHOW_MS);
  }
}