// Khung chờ (skeleton) có vệt sáng chạy qua — thay vòng xoay ở các danh sách để nội dung không "nhảy" khi tải xong.
//   <SkeletonBlock width="60%" height={14} />                 một thanh
//   <SkeletonList rows={3} />                                  thẻ danh sách mặc định (tiêu đề + 2 dòng)
//   <SkeletonGrid count={6} columns={3} aspect={1} />          lưới ảnh
// Tất cả vệt sáng dùng MỘT đồng hồ chung (useShimmer) nên nhiều khung cùng lúc vẫn chạy đồng bộ và rẻ.
// Bật "Giảm chuyển động" -> khung tĩnh, không vệt sáng.
import { LinearGradient } from "expo-linear-gradient";
import { createContext, memo, useContext, useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";

import { useTheme } from "../../context/ThemeContext";
import { useReduceMotion } from "../../hooks/useReduceMotion";

const DURATION = 1200;
const ShimmerClock = createContext(null);

/** Bọc một nhóm khung chờ để chúng dùng chung một đồng hồ (không bắt buộc). */
export const ShimmerGroup = ({ children }) => {
  const progress = useShimmerProgress();
  return <ShimmerClock.Provider value={progress}>{children}</ShimmerClock.Provider>;
};

function useShimmerProgress(enabled = true) {
  const reduce = useReduceMotion();
  const progress = useSharedValue(0);
  useEffect(() => {
    if (reduce || !enabled) {
      cancelAnimation(progress);
      progress.value = 0;
      return undefined;
    }
    progress.value = 0;
    progress.value = withRepeat(withTiming(1, { duration: DURATION, easing: Easing.inOut(Easing.quad) }), -1, false);
    return () => cancelAnimation(progress);
  }, [reduce, enabled, progress]);
  return { progress, reduce };
}

const Highlight = memo(function Highlight({ width, clock, color }) {
  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: interpolate(clock.progress.value, [0, 1], [-width, width]) }],
  }));
  if (!width || clock.reduce) return null;
  return (
    <Animated.View style={[StyleSheet.absoluteFill, style]} pointerEvents="none">
      <LinearGradient
        colors={["transparent", color, "transparent"]}
        start={{ x: 0, y: 0.5 }}
        end={{ x: 1, y: 0.5 }}
        style={StyleSheet.absoluteFill}
      />
    </Animated.View>
  );
});

function useClock() {
  const shared = useContext(ShimmerClock);
  const own = useShimmerProgress(!shared); // trong ShimmerGroup thì không tự chạy đồng hồ riêng
  return shared || own;
}

export const SkeletonBlock = memo(function SkeletonBlock({ width = "100%", height = 12, radius = 6, style }) {
  const { colors, isDark } = useTheme();
  const clock = useClock();
  const [w, setW] = useState(0);
  return (
    <View
      onLayout={(e) => setW(e.nativeEvent.layout.width)}
      style={[{ width, height, borderRadius: radius, backgroundColor: isDark ? colors.border : "#e8edf4", overflow: "hidden" }, style]}
    >
      <Highlight width={w} clock={clock} color={isDark ? "rgba(255,255,255,0.08)" : "rgba(255,255,255,0.55)"} />
    </View>
  );
});

/** Thẻ danh sách: tiêu đề ngắn + hai dòng nội dung. */
export const SkeletonList = memo(function SkeletonList({ rows = 3, cardStyle, label = "Đang tải" }) {
  const { colors } = useTheme();
  return (
    <ShimmerGroup>
      <View accessibilityRole="progressbar" accessibilityLabel={label}>
        {Array.from({ length: rows }, (_, i) => (
          <View key={i} style={[styles.card, { backgroundColor: colors.card }, cardStyle]}>
            <SkeletonBlock width="40%" height={14} />
            <SkeletonBlock width="92%" style={styles.gap} />
            <SkeletonBlock width={i % 2 ? "55%" : "70%"} style={styles.gap} />
          </View>
        ))}
      </View>
    </ShimmerGroup>
  );
});

/** Lưới ảnh (vd. ảnh check-in). */
export const SkeletonGrid = memo(function SkeletonGrid({ count = 6, columns = 3, gap = 8, aspect = 1, label = "Đang tải ảnh" }) {
  const [w, setW] = useState(0);
  const size = w ? (w - gap * (columns - 1)) / columns : 0;
  return (
    <ShimmerGroup>
      <View
        accessibilityRole="progressbar"
        accessibilityLabel={label}
        onLayout={(e) => setW(e.nativeEvent.layout.width)}
        style={[styles.grid, { gap }]}
      >
        {!!size &&
          Array.from({ length: count }, (_, i) => (
            <SkeletonBlock key={i} width={size} height={size / aspect} radius={12} />
          ))}
      </View>
    </ShimmerGroup>
  );
});

const styles = StyleSheet.create({
  card: { borderRadius: 16, padding: 14, marginBottom: 10 },
  gap: { marginTop: 9 },
  grid: { flexDirection: "row", flexWrap: "wrap" },
});
