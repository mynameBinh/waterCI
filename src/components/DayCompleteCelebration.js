// Ăn mừng khi người dùng VỪA hoàn thành trọn một ngày (đủ nước + xong mục tiêu, chuỗi ngày tăng).
//   • Vòng sóng nước lan ra từ giữa màn hình + các giọt nước bắn tung rồi rơi xuống (Reanimated, luồng UI).
//   • Thẻ giữa màn hình: "Hoàn thành ngày!" + số chuỗi ngày lật từ số cũ lên số mới.
//   • Không chặn thao tác (pointerEvents="none"), tự biến mất sau ~2,6 giây rồi gọi onDone.
//   • "Giảm chuyển động" bật: chỉ hiện / ẩn thẻ, không sóng, không giọt nước.
// Dùng: <DayCompleteCelebration visible={!!cele} from={cele?.from} to={cele?.to} onDone={() => setCele(null)} />
import { Ionicons } from "@expo/vector-icons";
import { memo, useEffect, useMemo } from "react";
import { StyleSheet, Text, useWindowDimensions, View } from "react-native";
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { useTheme } from "../context/ThemeContext";
import { useReduceMotion } from "../hooks/useReduceMotion";

const TOTAL_MS = 2600;
const DROPS = 18;
const RINGS = 3;

// Toạ độ bay của từng giọt được tính sẵn một lần (ổn định giữa các lần render)
function makeDrops(seed = 7) {
  let s = seed;
  const rnd = () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
  return Array.from({ length: DROPS }, (_, i) => {
    const angle = (i / DROPS) * Math.PI * 2 + rnd() * 0.35;
    const dist = 110 + rnd() * 90;
    return {
      dx: Math.cos(angle) * dist,
      dy: Math.sin(angle) * dist * 0.8 - 40,
      size: 7 + rnd() * 7,
      delay: rnd() * 90,
      fall: 90 + rnd() * 80,
    };
  });
}

const Drop = memo(function Drop({ d, progress, color }) {
  const style = useAnimatedStyle(() => {
    const p = progress.value;
    // 0..0.45 bắn ra, 0.45..1 rơi xuống + mờ dần
    const out = interpolate(p, [0, 0.45], [0, 1], "clamp");
    const fall = interpolate(p, [0.45, 1], [0, 1], "clamp");
    return {
      opacity: interpolate(p, [0, 0.05, 0.7, 1], [0, 1, 1, 0], "clamp"),
      transform: [
        { translateX: d.dx * out },
        { translateY: d.dy * out + d.fall * fall * fall },
        { scale: interpolate(p, [0, 0.2, 1], [0.3, 1, 0.6], "clamp") },
      ],
    };
  });
  return (
    <Animated.View
      style={[styles.drop, { width: d.size, height: d.size * 1.25, borderRadius: d.size, backgroundColor: color }, style]}
    />
  );
});

const Ring = memo(function Ring({ index, progress, color, size }) {
  const style = useAnimatedStyle(() => {
    const start = index * 0.12;
    const p = interpolate(progress.value, [start, start + 0.6], [0, 1], "clamp");
    return {
      opacity: interpolate(p, [0, 0.15, 1], [0, 0.55, 0], "clamp"),
      transform: [{ scale: interpolate(p, [0, 1], [0.2, 1.6]) }],
    };
  });
  return <Animated.View style={[styles.ring, { width: size, height: size, borderRadius: size / 2, borderColor: color }, style]} />;
});

// Số lật: số cũ trượt lên & mờ đi, số mới trượt lên từ dưới
const RollingNumber = memo(function RollingNumber({ from, to, color, delay = 450 }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = 0;
    t.value = withDelay(delay, withSpring(1, { damping: 14, stiffness: 140 }));
  }, [from, to, delay, t]);
  const oldStyle = useAnimatedStyle(() => ({
    opacity: 1 - t.value,
    transform: [{ translateY: -26 * t.value }],
  }));
  const newStyle = useAnimatedStyle(() => ({
    opacity: t.value,
    transform: [{ translateY: 26 * (1 - t.value) }],
  }));
  return (
    <View style={styles.numberBox}>
      {from !== to && <Animated.Text style={[styles.number, { color }, oldStyle]}>{from}</Animated.Text>}
      <Animated.Text style={[styles.number, { color }, from !== to ? styles.abs : null, from !== to ? newStyle : null]}>
        {to}
      </Animated.Text>
    </View>
  );
});

function DayCompleteCelebration({ visible, from = 0, to = 0, onDone }) {
  const { colors } = useTheme();
  const reduce = useReduceMotion();
  const { width } = useWindowDimensions();
  const drops = useMemo(() => makeDrops(), []);
  const progress = useSharedValue(0);
  const card = useSharedValue(0);

  useEffect(() => {
    if (!visible) return;
    progress.value = 0;
    card.value = 0;
    if (!reduce) progress.value = withTiming(1, { duration: 1500, easing: Easing.out(Easing.quad) });
    const finish = () => onDone?.();
    card.value = withSequence(
      withSpring(1, { damping: 13, stiffness: 180 }),
      withDelay(TOTAL_MS - 900, withTiming(0, { duration: 320 }, (ok) => {
        if (ok) scheduleOnRN(finish);
      })),
    );
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  const cardStyle = useAnimatedStyle(() => ({
    opacity: card.value,
    transform: [{ scale: reduce ? 1 : interpolate(card.value, [0, 1], [0.6, 1]) }],
  }));

  if (!visible) return null;
  const ringSize = Math.min(width * 0.8, 320);

  return (
    <View pointerEvents="none" style={styles.host} accessibilityLiveRegion="polite"
      accessibilityLabel={`Hoàn thành ngày. Chuỗi ${to} ngày`}>
      {!reduce && (
        <View style={styles.center}>
          {Array.from({ length: RINGS }, (_, i) => (
            <Ring key={i} index={i} progress={progress} color={colors.primary} size={ringSize} />
          ))}
          {drops.map((d, i) => (
            <Drop key={i} d={d} progress={progress} color={i % 3 ? colors.primary : "#7dd3fc"} />
          ))}
        </View>
      )}
      <Animated.View style={[styles.card, { backgroundColor: colors.card, shadowColor: colors.primary }, cardStyle]}>
        <View style={[styles.iconWrap, { backgroundColor: colors.primarySoft }]}>
          <Ionicons name="water" size={26} color={colors.primary} />
        </View>
        <Text style={[styles.title, { color: colors.text }]}>Hoàn thành ngày!</Text>
        <View style={styles.streakRow}>
          <Ionicons name="flame" size={20} color="#f97316" />
          <RollingNumber from={from} to={to} color={colors.text} />
          <Text style={[styles.unit, { color: colors.textMuted }]}>ngày liên tiếp</Text>
        </View>
      </Animated.View>
    </View>
  );
}

export default memo(DayCompleteCelebration);

const styles = StyleSheet.create({
  host: { ...StyleSheet.absoluteFillObject, zIndex: 1200, elevation: 50, alignItems: "center", justifyContent: "center" },
  center: { position: "absolute", alignItems: "center", justifyContent: "center" },
  ring: { position: "absolute", borderWidth: 3 },
  drop: { position: "absolute" },
  card: {
    alignItems: "center",
    paddingHorizontal: 26,
    paddingVertical: 20,
    borderRadius: 24,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.3,
    shadowRadius: 24,
    elevation: 12,
  },
  iconWrap: { width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center", marginBottom: 10 },
  title: { fontSize: 20, fontWeight: "800" },
  streakRow: { flexDirection: "row", alignItems: "center", marginTop: 8 },
  numberBox: { height: 30, minWidth: 22, marginHorizontal: 6, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  number: { fontSize: 24, fontWeight: "900", lineHeight: 30 },
  abs: { position: "absolute" },
  unit: { fontSize: 14, fontWeight: "600" },
});
