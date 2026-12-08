// =============================================================================
// CoupleCallModal — màn hình cuộc gọi cặp đôi, cùng phong cách CoupleHeart:
//   hai con cá nhìn vào nhau trên đường nhịp tim (màu chuyển từ theme của BẠN sang theme của NGƯỜI ẤY), tim giữa đập theo nhịp.
//   Nền = ảnh assets/backgrounds/call/*.webp (không còn sóng nước).
//   • Đổ chuông / đang gọi : cá ở xa nhau, tim đập, bong bóng nổi.
//   • Kết nối              : hai cá bơi lại gần tim.
//   • Đang nói             : cá sát tim, tim "bùm" một lần + tia sáng, rồi ĐỨNG YÊN sau ACTIVE_ANIM_MS (chỉ còn chữ mm:ss nhảy).
//   • Kết thúc             : cá bơi ra xa, mọi loop dừng.
//
// Tiết kiệm pin / nóng máy:
//   - Mọi chuyển động dùng native driver (không có strokeDashoffset JS như CoupleHeart).
//   - Tất cả loop dừng hẳn khi app không "active" (khoá màn hình / ra app khác) hoặc khi đã vào pha "đứng yên".
//   - Đồng hồ mm:ss nằm trong component riêng (Timer): mỗi giây chỉ một <Text> render lại, cả cảnh biển không render lại.
//   - Bấm nút thu nhỏ (hoặc Back khi đang nói) -> Modal gỡ khỏi cây view, cảnh biển unmount, chỉ còn một viên thuốc nhỏ.
//
// Props: ui (từ useCoupleCall), colors, partnerName, onAccept, onHangup, onToggleMute, onToggleSpeaker,
//        partnerAiTheme? (key agent, vd "whale-avata"), partnerAccent? (key màu, vd "pink") — theme người ấy đang dùng;
//        TUỲ CHỌN và không cần truyền: giống CoupleHeart, thiếu thì cá người ấy dùng đúng theme / màu của bạn.
//        avatarSource / avatarUri không còn dùng (cá thay avatar) — DashboardScreen truyền vào cũng không sao.
// Đặt tại: src/components/couple/call/CoupleCallModal.js  (chỉnh số "../" nếu thư mục của bạn khác)
// =============================================================================
import { Ionicons } from "@expo/vector-icons";
import { memo, useEffect, useMemo, useState } from "react";
import { Animated, AppState, Easing, Image, ImageBackground, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Defs, LinearGradient, Path, RadialGradient, Stop } from "react-native-svg";
import { getAiAvatar, getAiAvatarStyle } from "../../../context/aiThemes";
import { useTheme } from "../../../context/ThemeContext";
import EdgeSwipeModal from "../../EdgeSwipeModal";
import { FACES_LEFT } from "../CoupleHeart";
import { buildWave } from "../CoupleHeartCatalog";

const DEV_PREVIEW = __DEV__;
const RED = "#ff453a";
// Ảnh nền cuộc gọi. Metro cần đường dẫn tĩnh: thêm màu khác thì thêm dòng (vd pink: require(".../pink.png")). Thiếu màu -> dùng ocean.
// Đường dẫn tính từ file này tới <project>/assets/backgrounds/call/.
const CALL_BG = {
  ocean: require("../../../../assets/backgrounds/call/ocean.webp"),
};
const FG = "#ffffff"; // chữ trên ảnh nền (nếu ảnh nền sáng thì đổi sang màu tối)
const FG_MUTED = "rgba(255,255,255,0.82)";
const GLASS = "rgba(255,255,255,0.22)"; // nền nút / chip kiểu kính mờ trên ảnh
const GREEN = "#34C759";
const ACTIVE_ANIM_MS = 3500; // vào cuộc gọi: chạy hiệu ứng "bùm" ngần này ms rồi đóng băng toàn bộ cảnh (đặt 0 để đứng yên ngay)

// ── số đo cảnh (lấy theo CoupleHeart) ──
const WH = 130; // cạnh ảnh cá (CoupleHeart = 81; chỉnh số này để to/nhỏ, mọi kích thước khác tự co theo)
const COLW = WH;
const HEART = 48;
const START_BACK = Math.round(WH * 0.20); // lúc xa nhau, mỗi cá thò ra khỏi mép màn hình bấy nhiêu px
const MEET = Math.round(WH * 0); // lúc sát nhau, hai khung ảnh chồng nhau bấy nhiêu px (ảnh cá có viền trong suốt nên mõm chỉ vừa chạm)
const WHALE_TOP = 10;
const LINE_Y = WHALE_TOP + Math.round(WH * 0.86); // đường nhịp tim chạy ngang phần bụng cá
const WAVE_H = 44;
const ROW_H = LINE_Y + 44;
const PAD_X = 24; // lề ngang của màn hình cuộc gọi; cảnh cá tràn ra hết lề này
const BG_DIM = 0.14; // phủ tối nhẹ lên ảnh nền để cá nổi hơn (0 = tắt)
const GLOW_OP = 0.6; // độ đậm quầng sáng quanh cá (0..1; 0 = tắt)
const GLOW_SCALE = 1.45; // quầng rộng gấp mấy lần cá

// phase -> cá bơi gần tim tới đâu (0..1) và tim đập bao nhiêu nhịp/phút
const NEAR = { ringing: 0.2, calling: 0.2, connecting: 0.6, active: 1, ended: 0 };
const BPM = { ringing: 92, calling: 66, connecting: 80, active: 66, ended: 40 };

const PREVIEW_PHASES = [
  ["ringing", "Đổ chuông"],
  ["calling", "Đang gọi"],
  ["connecting", "Kết nối"],
  ["active", "Đang nói"],
  ["ended", "Kết thúc"],
];

const fmt = (s) => {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${String(m).padStart(2, "0")}:${ss}`;
};

const useAV = (initial) => {
  const [v] = useState(() => new Animated.Value(initial));
  return v;
};

function useAppActive() {
  const [active, setActive] = useState(AppState.currentState === "active");
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => setActive(state === "active"));
    return () => sub.remove();
  }, []);
  return active;
}

// Đồng hồ tính theo startedAt, không giữ interval chạy khi app xuống nền.
function useElapsed(startedAt, running, appActive) {
  const [sec, setSec] = useState(0);
  useEffect(() => {
    if (!running || !startedAt || !appActive) return undefined;
    const tick = () => setSec(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [running, startedAt, appActive]);
  return sec;
}

// Tách riêng để mỗi giây chỉ render lại đúng một <Text>.
const Timer = memo(function Timer({ startedAt, appActive, style }) {
  const sec = useElapsed(startedAt, true, appActive);
  return <Text style={style}>{fmt(sec)}</Text>;
});

// Bong bóng rỗng nổi lên (lặp, native).
const Bubble = memo(function Bubble({ live, x, y, dx, dy, size, dur, delay, color }) {
  const v = useAV(0);
  useEffect(() => {
    if (!live) return undefined;
    v.setValue(0);
    const run = Animated.sequence([
      Animated.delay(delay),
      Animated.loop(Animated.timing(v, { toValue: 1, duration: dur, easing: Easing.linear, useNativeDriver: true })),
    ]);
    run.start();
    return () => run.stop();
  }, [live, delay, dur, v]);
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: "absolute", left: x, top: y, width: size, height: size, borderRadius: size,
        borderWidth: 1, borderColor: color,
        opacity: v.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 0.7, 0] }),
        transform: [
          { translateX: v.interpolate({ inputRange: [0, 1], outputRange: [0, dx] }) },
          { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [0, dy] }) },
          { scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 1.15] }) },
        ],
      }}
    />
  );
});

// Ảnh cá + quầng sáng mềm theo màu theme của người đó (SVG tĩnh, không animation, không shadow nên không tốn GPU thêm).
const Fish = memo(function Fish({ source, themeKey, flip, glow, gid }) {
  const transparent = (getAiAvatarStyle(themeKey) || {}).borderRadius === 0;
  const halo = WH * GLOW_SCALE;
  return (
    <View style={{ width: WH, height: WH }}>
      {GLOW_OP > 0 && (
        <View pointerEvents="none" style={{ position: "absolute", left: (WH - halo) / 2, top: (WH - halo) / 2, width: halo, height: halo }}>
          <Svg width={halo} height={halo}>
            <Defs>
              <RadialGradient id={`fg${gid}`} cx="50%" cy="50%" r="50%">
                <Stop offset="0%" stopColor={glow} stopOpacity={GLOW_OP} />
                <Stop offset="55%" stopColor={glow} stopOpacity={GLOW_OP * 0.45} />
                <Stop offset="100%" stopColor={glow} stopOpacity={0} />
              </RadialGradient>
            </Defs>
            <Circle cx={halo / 2} cy={halo / 2} r={halo / 2} fill={`url(#fg${gid})`} />
          </Svg>
        </View>
      )}
      <Image
        source={source}
        resizeMode={transparent ? "contain" : "cover"}
        fadeDuration={0}
        accessibilityIgnoresInvertColors
        style={{ width: WH, height: WH, borderRadius: transparent ? 0 : WH * 0.3, transform: flip ? [{ scaleX: -1 }] : undefined }}
      />
    </View>
  );
});

const SPARKS = Array.from({ length: 8 }, (_, i) => {
  const a = (i / 8) * Math.PI * 2 + 0.3;
  return { dx: Math.cos(a) * 80, dy: Math.sin(a) * 48 - 8, s: 8 + (i % 3) * 3, heart: i % 3 === 2 };
});

// ── cảnh biển + hai cá + tim ─────────────────────────────────────────────────
const CallScene = memo(function CallScene({ phase, startedAt, appActive, colors, partnerAiTheme, partnerAccent }) {
  const { aiThemeKey, accentKey, accents } = useTheme();
  const tint = colors.primary;
  const pTint = accents?.[partnerAccent]?.primary || tint; // màu theme của người ấy
  const [w, setW] = useState(0);
  const [doneFor, setDoneFor] = useState(0);

  // đã "đứng yên"? (kết thúc, hoặc đã chạy xong hiệu ứng bùm của cuộc gọi này) -> mọi loop tắt
  const settled = phase === "ended" || (phase === "active" && doneFor === startedAt);
  const live = appActive && !settled;
  const waiting = phase === "ringing" || phase === "calling";
  const bpm = BPM[phase] || 66;
  const target = NEAR[phase] ?? 0;

  const near = useAV(0);
  const bobL = useAV(0.5);
  const bobR = useAV(0);
  const beatT = useAV(0);
  const pop = useAV(1);
  const burst = useAV(0);

  useEffect(() => {
    if (phase !== "active" || !startedAt) return undefined;
    const t = setTimeout(() => setDoneFor(startedAt), ACTIVE_ANIM_MS);
    return () => clearTimeout(t);
  }, [phase, startedAt]);

  // hai cá bơi lại gần / ra xa theo pha (spring chạy một lần rồi tự dừng)
  useEffect(() => {
    const run = Animated.spring(near, { toValue: target, friction: 9, tension: 55, useNativeDriver: true });
    run.start();
    return () => run.stop();
  }, [target, near]);

  // vào cuộc gọi: tim nảy + toả tia sáng đúng một lần
  useEffect(() => {
    burst.setValue(0);
    if (phase !== "active" || !startedAt) return undefined;
    const run = Animated.parallel([
      Animated.sequence([
        Animated.timing(pop, { toValue: 1.35, duration: 150, useNativeDriver: true }),
        Animated.spring(pop, { toValue: 1, friction: 4, tension: 160, useNativeDriver: true }),
      ]),
      Animated.timing(burst, { toValue: 1, duration: 1100, easing: Easing.out(Easing.quad), useNativeDriver: true }),
    ]);
    run.start();
    return () => run.stop();
  }, [phase, startedAt, pop, burst]);

  // nhịp tim: một loop native duy nhất (tim đập + vòng sóng); dừng và về nghỉ khi không live
  useEffect(() => {
    if (!live) {
      beatT.setValue(0);
      return undefined;
    }
    const run = Animated.loop(Animated.timing(beatT, { toValue: 1, duration: 60000 / bpm, easing: Easing.linear, useNativeDriver: true }));
    run.start();
    return () => run.stop();
  }, [live, bpm, beatT]);

  // cá nhấp nhô (lệch pha); dừng thì về giữa
  useEffect(() => {
    if (!live) {
      bobL.setValue(0.5);
      bobR.setValue(0.5);
      return undefined;
    }
    const mk = (v) =>
      Animated.loop(
        Animated.sequence([
          Animated.timing(v, { toValue: 1, duration: 1300, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
          Animated.timing(v, { toValue: 0, duration: 1300, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        ]),
      );
    const run = Animated.parallel([mk(bobL), mk(bobR)]);
    run.start();
    return () => run.stop();
  }, [live, bobL, bobR]);

  const travelMax = Math.max(0, w / 2 - COLW + MEET + START_BACK); // quãng mỗi cá bơi từ lúc xa tới lúc sát
  const leftX = near.interpolate({ inputRange: [0, 1], outputRange: [0, travelMax] });
  const rightX = near.interpolate({ inputRange: [0, 1], outputRange: [0, -travelMax] });
  const bobYL = bobL.interpolate({ inputRange: [0, 1], outputRange: [3, -3] });
  const bobYR = bobR.interpolate({ inputRange: [0, 1], outputRange: [3, -3] });
  const kissL = near.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "-6deg"] }); // sát nhau thì hai cá chúi mõm vào nhau
  const kissR = near.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "6deg"] });
  const tiltL = bobL.interpolate({ inputRange: [0, 1], outputRange: ["3deg", "-4deg"] });
  const tiltR = bobR.interpolate({ inputRange: [0, 1], outputRange: ["-3deg", "4deg"] });

  const beatScale = useMemo(() => beatT.interpolate({ inputRange: [0, 0.1, 0.22, 0.32, 0.44, 1], outputRange: [1, 1.26, 1, 1.14, 1, 1] }), [beatT]);
  const heartScale = useMemo(() => Animated.multiply(beatScale, pop), [beatScale, pop]);
  const ringScale = useMemo(() => beatT.interpolate({ inputRange: [0, 0.55], outputRange: [1, 1.9], extrapolate: "clamp" }), [beatT]);
  const ringOp = useMemo(() => beatT.interpolate({ inputRange: [0, 0.02, 0.55], outputRange: [0, 0.35, 0], extrapolate: "clamp" }), [beatT]);

  const { d } = useMemo(() => buildWave("ecg", w, WAVE_H / 2, phase === "ended" ? 0 : 0.75), [w, phase]);
  const bubbles = useMemo(
    () => [0.1, 0.32, 0.68, 0.9].map((f, i) => ({ x: Math.round(w * f), y: LINE_Y - 6 - (i % 2) * 8, dx: i % 2 ? 6 : -6, dy: -(70 + (i % 3) * 25), size: 5 + (i % 3) * 2, dur: 3200 + i * 500, delay: i * 600 })),
    [w],
  );

  const mySrc = getAiAvatar(aiThemeKey, accentKey);
  const pTheme = partnerAiTheme || aiThemeKey;
  const partnerSrc = getAiAvatar(pTheme, partnerAccent || accentKey);
  const full = phase === "active";

  return (
    <View style={styles.scene} onLayout={(e) => setW(Math.round(e.nativeEvent.layout.width))} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      {w > 0 && (
        <>
          {/* đường nhịp tim: nền trắng mờ cho dễ thấy trên ảnh, bên trên là gradient màu mình -> màu người ấy; đứt nét khi còn chờ */}
          <View pointerEvents="none" style={styles.wave}>
            <Svg width={w} height={WAVE_H}>
              <Defs>
                <LinearGradient id="ecgGrad" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2={w} y2="0">
                  <Stop offset="0" stopColor={tint} />
                  <Stop offset="1" stopColor={pTint} />
                </LinearGradient>
              </Defs>
              <Path d={d} stroke="#ffffff" strokeOpacity={0.35} strokeWidth={5} fill="none" strokeLinecap="round" strokeLinejoin="round" strokeDasharray={waiting ? [4, 6] : undefined} />
              <Path d={d} stroke="url(#ecgGrad)" strokeOpacity={waiting ? 0.75 : 1} strokeWidth={2.8} fill="none" strokeLinecap="round" strokeLinejoin="round" strokeDasharray={waiting ? [4, 6] : undefined} />
            </Svg>
          </View>

          {live && <Animated.View pointerEvents="none" style={[styles.beatRing, { left: w / 2 - HEART / 2, borderColor: tint, opacity: ringOp, transform: [{ scale: ringScale }] }]} />}

          {/* hai con cá nhìn vào nhau */}
          <Animated.View pointerEvents="none" style={[styles.col, { left: -START_BACK, transform: [{ translateX: leftX }] }]}>
            <Animated.View style={{ marginTop: WHALE_TOP, transform: [{ translateY: bobYL }, { rotate: tiltL }, { rotate: kissL }] }}>
              <Fish source={mySrc} themeKey={aiThemeKey} flip={FACES_LEFT} glow={colors.primaryLight || tint} gid="L" />
            </Animated.View>
          </Animated.View>
          <Animated.View pointerEvents="none" style={[styles.col, { right: -START_BACK, transform: [{ translateX: rightX }] }]}>
            <Animated.View style={{ marginTop: WHALE_TOP, transform: [{ translateY: bobYR }, { rotate: tiltR }, { rotate: kissR }] }}>
              <Fish source={partnerSrc} themeKey={pTheme} flip={!FACES_LEFT} glow={accents?.[partnerAccent]?.light || colors.primaryLight || tint} gid="R" />
            </Animated.View>
          </Animated.View>

          {live && waiting && bubbles.map((b, i) => <Bubble key={i} live={live} x={b.x} y={b.y} dx={b.dx} dy={b.dy} size={b.size} dur={b.dur} delay={b.delay} color={FG} />)}

          {/* tim giữa */}
          <Animated.View
            pointerEvents="none"
            style={[styles.heart, { left: w / 2 - HEART / 2, backgroundColor: full ? tint : colors.card, borderColor: full ? tint : colors.primaryBorder || colors.border, transform: [{ scale: heartScale }] }]}
          >
            <Ionicons name={full ? "heart" : "heart-outline"} size={28} color={full ? "#ffffff" : phase === "ended" ? colors.textMuted : tint} />
          </Animated.View>

          {/* tia sáng khi vừa nối máy (chỉ trong lúc hiệu ứng chạy) */}
          {phase === "active" && !settled && (
            <View pointerEvents="none" style={[styles.fx, { left: w / 2, top: LINE_Y }]}>
              {SPARKS.map((p, i) => (
                <Animated.View
                  key={i}
                  style={{
                    position: "absolute", left: -p.s / 2, top: -p.s / 2,
                    opacity: burst.interpolate({ inputRange: [0, 0.12, 0.7, 1], outputRange: [0, 1, 0.85, 0] }),
                    transform: [
                      { translateX: burst.interpolate({ inputRange: [0, 1], outputRange: [0, p.dx] }) },
                      { translateY: burst.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0, p.dy, p.dy + 12] }) },
                      { scale: burst.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0.4, 1.2, 0.8] }) },
                    ],
                  }}
                >
                  {p.heart ? <Ionicons name="heart" size={p.s + 5} color={i % 2 ? tint : pTint} /> : <View style={{ width: p.s, height: p.s, borderRadius: p.s, backgroundColor: i % 2 ? "#ffd166" : pTint }} />}
                </Animated.View>
              ))}
            </View>
          )}
        </>
      )}
    </View>
  );
});

const CallBtn = ({ icon, label, bg, fg, size = 66, rotate, onPress, a11y }) => (
  <View style={styles.btnWrap}>
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={a11y || label}
      style={({ pressed }) => [styles.btn, { width: size, height: size, borderRadius: size / 2, backgroundColor: bg, opacity: pressed ? 0.8 : 1, transform: [{ scale: pressed ? 0.94 : 1 }] }]}
    >
      <Ionicons name={icon} size={size * 0.42} color={fg} style={rotate ? { transform: [{ rotate }] } : null} />
    </Pressable>
    <Text numberOfLines={1} allowFontScaling={false} style={styles.btnLabel}>{label}</Text>
  </View>
);

const CoupleCallModal = memo(function CoupleCallModal({ ui, colors, partnerName, partnerAiTheme, partnerAccent, onAccept, onHangup, onToggleMute, onToggleSpeaker }) {
  const insets = useSafeAreaInsets();
  const { accentKey } = useTheme();
  const bgSource = CALL_BG[accentKey] || CALL_BG.ocean;
  const [pv, setPv] = useState(null); // trạng thái xem thử (chỉ dev)
  const [mini, setMini] = useState(false); // đã thu nhỏ thành viên thuốc
  const appActive = useAppActive();

  const real = ui.phase !== "idle";
  const cur = (DEV_PREVIEW && pv) || (real ? ui : null);
  const phase = cur?.phase || "idle";

  // Vào pha không thu nhỏ được (đổ chuông / đang gọi / kết thúc / rảnh) thì tự mở lại, cuộc gọi sau không bị kẹt ở trạng thái thu nhỏ.
  const [prevPhase, setPrevPhase] = useState(phase);
  if (phase !== prevPhase) {
    setPrevPhase(phase);
    if (phase !== "connecting" && phase !== "active" && mini) setMini(false);
  }

  const setPreviewPhase = (p) =>
    setPv((o) => ({ muted: false, speaker: false, partner: "", note: "", ...(o || {}), phase: p, startedAt: p === "active" ? Date.now() : 0 }));

  const mute = () => (pv ? setPv((o) => ({ ...o, muted: !o.muted })) : onToggleMute?.());
  const speaker = () => (pv ? setPv((o) => ({ ...o, speaker: !o.speaker })) : onToggleSpeaker?.());
  const hangup = () => { setMini(false); if (pv) setPv(null); else onHangup?.(); };
  const accept = () => (pv ? setPreviewPhase("active") : onAccept?.());

  const canMinimize = phase === "connecting" || phase === "active";
  // Back / vuốt cạnh: đang nói thì thu nhỏ (cuộc gọi vẫn chạy), còn lại giữ hành vi cũ (từ chối / huỷ).
  const onBack = () => (canMinimize ? setMini(true) : hangup());

  const chip = DEV_PREVIEW && !real && !pv && (
    <Pressable onPress={() => setPreviewPhase("ringing")} style={[styles.devChip, { top: insets.top + 2 }]} accessibilityLabel="Xem thử giao diện cuộc gọi">
      <Text style={styles.devChipText}>📞 Xem thử</Text>
    </Pressable>
  );
  if (!cur) return chip || null;

  const status =
    cur.note ||
    (phase === "ringing" ? "Đang gọi đến…" :
      phase === "calling" ? "Đang gọi…" :
      phase === "connecting" ? "Đang kết nối…" :
      phase === "ended" ? "Cuộc gọi đã kết thúc" : "");
  const name = cur.partner || partnerName || "Người ấy";

  if (mini && canMinimize) {
    return (
      <>
        {chip}
        <View pointerEvents="box-none" style={[styles.pillWrap, { top: insets.top + 6 }]}>
          <Pressable onPress={() => setMini(false)} accessibilityRole="button" accessibilityLabel="Mở lại cuộc gọi" style={[styles.pill, { backgroundColor: GREEN }]}>
            <Ionicons name="call" size={14} color="#fff" />
            {phase === "active" ? (
              <Timer startedAt={cur.startedAt} appActive={appActive} style={styles.pillText} />
            ) : (
              <Text style={styles.pillText}>{status}</Text>
            )}
            <Text numberOfLines={1} style={[styles.pillText, styles.pillName]}>{name}</Text>
          </Pressable>
        </View>
      </>
    );
  }

  return (
    <>
      {chip}
      <EdgeSwipeModal visible animationType="fade" statusBarTranslucent onRequestClose={onBack}>
        <ImageBackground source={bgSource} resizeMode="cover" style={[styles.root, { backgroundColor: colors.background, paddingTop: insets.top + 12, paddingBottom: Math.max(insets.bottom, 16) + 24 }]}>
          {BG_DIM > 0 && <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: `rgba(0,0,0,${BG_DIM})` }]} />}
          {DEV_PREVIEW && pv && (
            <View style={styles.devBar}>
              {PREVIEW_PHASES.map(([p, label]) => (
                <Pressable key={p} onPress={() => setPreviewPhase(p)} style={[styles.devPill, { backgroundColor: phase === p ? colors.primary : GLASS }]}>
                  <Text style={[styles.devPillText, { color: "#fff" }]}>{label}</Text>
                </Pressable>
              ))}
              <Pressable onPress={() => setPv(null)} style={[styles.devPill, { backgroundColor: RED }]}>
                <Text style={[styles.devPillText, { color: "#fff" }]}>Đóng</Text>
              </Pressable>
            </View>
          )}

          <View style={styles.topRow}>
            {canMinimize ? (
              <Pressable onPress={() => setMini(true)} hitSlop={10} style={styles.topSide} accessibilityRole="button" accessibilityLabel="Thu nhỏ cuộc gọi">
                <Ionicons name="chevron-down" size={26} color={FG_MUTED} />
              </Pressable>
            ) : (
              <View style={styles.topSide} />
            )}
            <Text style={[styles.top, { color: FG_MUTED }]}>Cuộc gọi thoại</Text>
            <View style={styles.topSide} />
          </View>

          <View style={styles.center}>
            <CallScene phase={phase} startedAt={cur.startedAt} appActive={appActive} colors={colors} partnerAiTheme={partnerAiTheme} partnerAccent={partnerAccent} />
            <Text numberOfLines={1} style={[styles.name, { color: FG }]}>{name}</Text>
            {phase === "active" ? (
              <Timer startedAt={cur.startedAt} appActive={appActive} style={[styles.status, styles.timer, { color: FG }]} />
            ) : (
              <Text style={[styles.status, { color: FG }]}>{status}</Text>
            )}
            {phase === "active" && cur.note ? <Text style={[styles.note, { color: FG_MUTED }]}>{cur.note}</Text> : null}
          </View>

          {phase === "ringing" ? (
            <View style={styles.controls}>
              <CallBtn icon="call" label="Từ chối" bg={RED} fg="#fff" size={72} rotate="135deg" onPress={hangup} />
              <CallBtn icon="call" label="Nghe" bg={GREEN} fg="#fff" size={72} onPress={accept} />
            </View>
          ) : phase !== "ended" ? (
            <View style={styles.controls}>
              <CallBtn
                icon={cur.muted ? "mic-off" : "mic"}
                label={cur.muted ? "Đã tắt mic" : "Mic"}
                bg={cur.muted ? "#fff" : GLASS}
                fg={cur.muted ? colors.primary : "#fff"}
                onPress={mute}
                a11y={cur.muted ? "Bật mic" : "Tắt mic"}
              />
              <CallBtn
                icon={cur.speaker ? "volume-high" : "volume-medium"}
                label={cur.speaker ? "Loa ngoài" : "Loa"}
                bg={cur.speaker ? "#fff" : GLASS}
                fg={cur.speaker ? colors.primary : "#fff"}
                onPress={speaker}
                a11y={cur.speaker ? "Tắt loa ngoài" : "Bật loa ngoài"}
              />
              <CallBtn icon="call" label="Ngắt" bg={RED} fg="#fff" rotate="135deg" onPress={hangup} a11y="Ngắt cuộc gọi" />
            </View>
          ) : (
            <View style={styles.controls} />
          )}
        </ImageBackground>
      </EdgeSwipeModal>
    </>
  );
});

export default CoupleCallModal;

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: "center", justifyContent: "space-between", paddingHorizontal: PAD_X },
  topRow: { alignSelf: "stretch", flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  topSide: { width: 40, height: 32, alignItems: "flex-start", justifyContent: "center" },
  top: { fontSize: 13, fontWeight: "700", letterSpacing: 0.3 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", alignSelf: "stretch" },
  scene: { alignSelf: "stretch", height: ROW_H, marginHorizontal: -PAD_X, marginBottom: 8 },
  wave: { position: "absolute", left: 0, right: 0, top: LINE_Y - WAVE_H / 2, height: WAVE_H },
  beatRing: { position: "absolute", top: LINE_Y - HEART / 2, width: HEART, height: HEART, borderRadius: HEART / 2, borderWidth: 2 },
  col: { position: "absolute", top: 0, width: COLW, height: ROW_H, alignItems: "center" },
  heart: { position: "absolute", top: LINE_Y - HEART / 2, width: HEART, height: HEART, borderRadius: HEART / 2, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  fx: { position: "absolute", width: 0, height: 0 },
  name: { fontSize: 28, fontWeight: "800", maxWidth: "90%", textShadowColor: "rgba(0,0,0,0.25)", textShadowRadius: 6, textShadowOffset: { width: 0, height: 1 } },
  status: { marginTop: 8, minHeight: 24, fontSize: 16, fontWeight: "600", textAlign: "center" },
  timer: { fontVariant: ["tabular-nums"], fontSize: 18 },
  note: { marginTop: 4, fontSize: 13, fontWeight: "600", textAlign: "center" },
  controls: { flexDirection: "row", justifyContent: "center", gap: 28, minHeight: 100 },
  btnWrap: { alignItems: "center", width: 84 },
  btn: { alignItems: "center", justifyContent: "center" },
  btnLabel: { marginTop: 8, fontSize: 12.5, fontWeight: "700", color: FG_MUTED },
  pillWrap: { position: "absolute", left: 0, right: 0, alignItems: "center", zIndex: 999, elevation: 20 },
  pill: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingVertical: 7, borderRadius: 18, maxWidth: "80%" },
  pillText: { color: "#fff", fontSize: 13, fontWeight: "700", fontVariant: ["tabular-nums"] },
  pillName: { flexShrink: 1, opacity: 0.9 },
  devChip: { position: "absolute", left: 8, zIndex: 999, elevation: 20, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, backgroundColor: "rgba(0,0,0,0.55)" },
  devChipText: { fontSize: 11, fontWeight: "700", color: "#fff" },
  devBar: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 6, marginBottom: 8 },
  devPill: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14 },
  devPillText: { fontSize: 12, fontWeight: "700" },
});