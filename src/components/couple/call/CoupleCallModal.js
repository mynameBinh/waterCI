// =============================================================================
// CoupleCallModal — màn hình cuộc gọi cặp đôi (thay khối <Modal> viết thẳng trong DashboardScreen).
//   • Avatar lớn + vòng sóng đập khi đang gọi / đổ chuông / kết nối; vào cuộc gọi thì đứng yên (đỡ tốn pin).
//   • Đồng hồ mm:ss khi đang nói. Nút có nhãn: Mic / Loa / Ngắt; đổ chuông: Từ chối / Nghe.
//   • CHỈ KHI __DEV__: có chip "Xem thử" nhỏ ở góc trái trên + thanh chuyển pha để xem giao diện trong Expo Go
//     (không cần gọi thật). Bản build thật (production) không có chip này. Tắt tay: đặt DEV_PREVIEW = false.
// Props: ui (từ useCoupleCall), colors, partnerName, avatarSource?, avatarUri?,
//        onAccept, onHangup, onToggleMute, onToggleSpeaker.
// Đặt tại: src/components/couple/call/CoupleCallModal.js
// =============================================================================
import { Ionicons } from "@expo/vector-icons";
import { memo, useEffect, useState } from "react";
import { Animated, AppState, Easing, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Avatar } from "../../Avatar";
import EdgeSwipeModal from "../../EdgeSwipeModal";

const DEV_PREVIEW = __DEV__;
const RED = "#ff453a";
const GREEN = "#34C759";
const AV = 132;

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

// Hai vòng sóng toả ra từ avatar, lệch nhau nửa chu kỳ. Native driver, dừng hẳn khi pulsing=false.
function usePulse(pulsing) {
  const [a] = useState(() => new Animated.Value(0));
  const [b] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!pulsing) {
      a.setValue(0);
      b.setValue(0);
      return undefined;
    }
    const wave = (v) => Animated.loop(Animated.timing(v, { toValue: 1, duration: 2000, easing: Easing.out(Easing.quad), useNativeDriver: true }));
    const run = Animated.parallel([wave(a), Animated.sequence([Animated.delay(1000), wave(b)])]);
    run.start();
    return () => run.stop();
  }, [pulsing, a, b]);
  return [a, b];
}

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

const Ring = ({ v, color }) => (
  <Animated.View
    pointerEvents="none"
    style={[
      styles.ring,
      {
        backgroundColor: color,
        opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0] }),
        transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 1.9] }) }],
      },
    ]}
  />
);

const CoupleCallModal = memo(function CoupleCallModal({ ui, colors, partnerName, avatarSource, avatarUri, onAccept, onHangup, onToggleMute, onToggleSpeaker }) {
  const insets = useSafeAreaInsets();
  const [pv, setPv] = useState(null); // trạng thái xem thử (chỉ dev)
  const appActive = useAppActive();

  const real = ui.phase !== "idle";
  const cur = (DEV_PREVIEW && pv) || (real ? ui : null);
  const phase = cur?.phase || "idle";
  const sec = useElapsed(cur?.startedAt, phase === "active", appActive);
  const [ringA, ringB] = usePulse(appActive && (phase === "ringing" || phase === "calling" || phase === "connecting"));

  const setPreviewPhase = (p) =>
    setPv((o) => ({ muted: false, speaker: false, partner: "", note: "", ...(o || {}), phase: p, startedAt: p === "active" ? Date.now() : 0 }));

  const mute = () => (pv ? setPv((o) => ({ ...o, muted: !o.muted })) : onToggleMute?.());
  const speaker = () => (pv ? setPv((o) => ({ ...o, speaker: !o.speaker })) : onToggleSpeaker?.());
  const hangup = () => (pv ? setPv(null) : onHangup?.());
  const accept = () => (pv ? setPreviewPhase("active") : onAccept?.());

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
      phase === "active" ? fmt(sec) :
      phase === "ended" ? "Cuộc gọi đã kết thúc" : "");
  const name = cur.partner || partnerName || "Người ấy";
  const waiting = phase === "ringing" || phase === "calling" || phase === "connecting";

  return (
    <>
      {chip}
      <EdgeSwipeModal visible animationType="fade" statusBarTranslucent onRequestClose={hangup}>
        <View style={[styles.root, { backgroundColor: colors.background, paddingTop: insets.top + 12, paddingBottom: Math.max(insets.bottom, 16) + 24 }]}>
          {DEV_PREVIEW && pv && (
            <View style={styles.devBar}>
              {PREVIEW_PHASES.map(([p, label]) => (
                <Pressable key={p} onPress={() => setPreviewPhase(p)} style={[styles.devPill, { backgroundColor: phase === p ? colors.primary : colors.primarySoft }]}>
                  <Text style={[styles.devPillText, { color: phase === p ? "#fff" : colors.text }]}>{label}</Text>
                </Pressable>
              ))}
              <Pressable onPress={() => setPv(null)} style={[styles.devPill, { backgroundColor: RED }]}>
                <Text style={[styles.devPillText, { color: "#fff" }]}>Đóng</Text>
              </Pressable>
            </View>
          )}

          <Text style={[styles.top, { color: colors.textMuted }]}>Cuộc gọi thoại</Text>

          <View style={styles.center}>
            <View style={[styles.halo, { backgroundColor: colors.primarySoft }]} pointerEvents="none" />
            <View style={styles.avatarBox}>
              {waiting && (
                <>
                  <Ring v={ringA} color={colors.primary} />
                  <Ring v={ringB} color={colors.primary} />
                </>
              )}
              <Avatar name={name} size={AV} ringColor={colors.primary} uri={avatarUri} source={avatarSource} />
            </View>
            <Text numberOfLines={1} style={[styles.name, { color: colors.text }]}>{name}</Text>
            <Text style={[styles.status, { color: phase === "active" ? colors.primaryText || colors.primary : colors.textMuted }, phase === "active" && styles.timer]}>{status}</Text>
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
                bg={cur.muted ? colors.primary : colors.primarySoft}
                fg={cur.muted ? "#fff" : colors.primary}
                onPress={mute}
                a11y={cur.muted ? "Bật mic" : "Tắt mic"}
              />
              <CallBtn
                icon={cur.speaker ? "volume-high" : "volume-medium"}
                label={cur.speaker ? "Loa ngoài" : "Loa"}
                bg={cur.speaker ? colors.primary : colors.primarySoft}
                fg={cur.speaker ? "#fff" : colors.primary}
                onPress={speaker}
                a11y={cur.speaker ? "Tắt loa ngoài" : "Bật loa ngoài"}
              />
              <CallBtn icon="call" label="Ngắt" bg={RED} fg="#fff" rotate="135deg" onPress={hangup} a11y="Ngắt cuộc gọi" />
            </View>
          ) : (
            <View style={styles.controls} />
          )}
        </View>
      </EdgeSwipeModal>
    </>
  );
});

export default CoupleCallModal;

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: "center", justifyContent: "space-between", paddingHorizontal: 24 },
  top: { fontSize: 13, fontWeight: "700", letterSpacing: 0.3 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", alignSelf: "stretch" },
  halo: { position: "absolute", width: 320, height: 320, borderRadius: 160, opacity: 0.45 },
  avatarBox: { width: AV, height: AV, alignItems: "center", justifyContent: "center" },
  ring: { position: "absolute", width: AV, height: AV, borderRadius: AV / 2 },
  name: { marginTop: 28, fontSize: 28, fontWeight: "800", maxWidth: "90%" },
  status: { marginTop: 8, minHeight: 24, fontSize: 16, fontWeight: "600", textAlign: "center" },
  timer: { fontVariant: ["tabular-nums"], fontSize: 18 },
  controls: { flexDirection: "row", justifyContent: "center", gap: 28, minHeight: 100 },
  btnWrap: { alignItems: "center", width: 84 },
  btn: { alignItems: "center", justifyContent: "center" },
  btnLabel: { marginTop: 8, fontSize: 12.5, fontWeight: "700", color: "#9aa4b2" },
  devChip: { position: "absolute", left: 8, zIndex: 999, elevation: 20, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, backgroundColor: "rgba(0,0,0,0.55)" },
  devChipText: { fontSize: 11, fontWeight: "700", color: "#fff" },
  devBar: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 6, marginBottom: 8 },
  devPill: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14 },
  devPillText: { fontSize: 12, fontWeight: "700" },
});
