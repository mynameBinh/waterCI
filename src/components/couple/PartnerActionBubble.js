// =============================================================================
// PartnerActionBubble — bong bóng nổi lên phía trên con cá của người kia, kiểu menu nhanh của iOS.
//   • Nút "Gọi" (xanh lá) cho mọi người; thêm nút "Theo dõi" khi canFollow (tài khoản embe).
//   • Hiện: bung từ chỗ cái đuôi nhọn chạm vào cá (spring có nảy nhẹ), các nút nảy lên so le nhau, rung nhẹ.
//     Chạm ra ngoài để đóng (thu lại nhanh). Không có timer tự đóng, không có vòng lặp -> xong là nằm yên.
//   • Tự lật xuống phía dưới cá nếu phía trên không đủ chỗ; kẹp trong mép màn hình.
//   • Toàn bộ chuyển động dùng native driver.
// Props: anchor { cx, top, h } toạ độ con cá so với khung chứa (cx = tâm ngang, top = mép trên, h = cao); containerW;
//   colors; canFollow; callDisabled; onCall; onFollow; onClose.
// =============================================================================
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { memo, useCallback, useEffect, useMemo, useRef } from "react";
import { Animated, Easing, Pressable, StyleSheet, Text, View } from "react-native";

const ITEM_W = 66;
const CIRCLE = 52;
const PAD = 10;
const GAP = 4;
const LABEL_H = 16;
const BOX_H = PAD * 2 + CIRCLE + 6 + LABEL_H;
const TAIL = 12;
const SPACE = 10; // khoảng hở giữa đuôi nhọn và cá
const EDGE = 12;
const CALL_GREEN = "#34C759";

const PartnerActionBubble = memo(function PartnerActionBubble({ anchor, containerW, colors, canFollow, callDisabled, onCall, onFollow, onClose }) {
  const items = useMemo(
    () => [
      { key: "call", icon: "call", label: "Gọi", bg: CALL_GREEN, disabled: !!callDisabled },
      ...(canFollow ? [{ key: "follow", icon: "eye", label: "Theo dõi", bg: colors.primary, disabled: false }] : []),
    ],
    [canFollow, callDisabled, colors.primary],
  );
  const W = PAD * 2 + items.length * ITEM_W + (items.length - 1) * GAP;
  const total = BOX_H + TAIL + SPACE;
  const above = anchor.top - total >= EDGE + 20; // đủ chỗ phía trên cá thì đặt trên, không thì lật xuống dưới
  const left = Math.max(EDGE, Math.min(anchor.cx - W / 2, (containerW || W + EDGE * 2) - W - EDGE));
  const top = above ? anchor.top - total + SPACE : anchor.top + anchor.h - SPACE; // mép trên của khối (gồm đuôi)
  const tailX = Math.max(PAD + 12, Math.min(anchor.cx - left, W - PAD - 12));

  const appear = useRef(new Animated.Value(0)).current;
  const itemAnim = useMemo(() => items.map(() => new Animated.Value(0)), [items.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const closing = useRef(false);

  useEffect(() => {
    try { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); } catch { /* thiết bị không rung */ }
    const run = Animated.parallel([
      Animated.spring(appear, { toValue: 1, friction: 6.5, tension: 210, useNativeDriver: true }),
      ...itemAnim.map((v, i) => Animated.sequence([
        Animated.delay(60 + i * 55),
        Animated.spring(v, { toValue: 1, friction: 5, tension: 230, useNativeDriver: true }),
      ])),
    ]);
    run.start();
    return () => run.stop();
  }, [appear, itemAnim]);

  const dismiss = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    Animated.timing(appear, { toValue: 0, duration: 120, easing: Easing.in(Easing.quad), useNativeDriver: true }).start(() => onClose?.());
  }, [appear, onClose]);

  const act = useCallback(
    (key) => {
      if (closing.current) return;
      closing.current = true;
      try { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); } catch { /* thiết bị không rung */ }
      if (key === "call") onCall?.();
      else onFollow?.();
      onClose?.(); // chạy hành động ngay rồi đóng, không chờ hoạt ảnh thu lại -> bấm là có phản hồi liền
    },
    [onCall, onFollow, onClose],
  );

  const dy = above ? 16 : -16;
  const box = {
    opacity: appear.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 1, 1], extrapolate: "clamp" }),
    transform: [
      { translateY: appear.interpolate({ inputRange: [0, 1], outputRange: [dy, 0] }) },
      { scale: appear.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] }) }, // spring vượt 1 một chút -> nảy
    ],
    transformOrigin: `${Math.round(tailX)}px ${above ? "100%" : "0%"}`, // phồng ra từ chỗ đuôi chạm cá (RN cũ không hỗ trợ thì phồng từ tâm)
  };
  const surface = colors.card || "#ffffff";
  const border = colors.primaryBorder || colors.border || "rgba(0,0,0,0.08)";

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: appear.interpolate({ inputRange: [0, 1], outputRange: [0, 1] }) }]} pointerEvents="box-none">
        <Pressable style={[StyleSheet.absoluteFill, styles.dim]} onPress={dismiss} accessibilityRole="button" accessibilityLabel="Đóng" />
      </Animated.View>

      <Animated.View style={[styles.wrap, { left, top, width: W, height: BOX_H + TAIL }, box]} pointerEvents="box-none">
        {/* đuôi nhọn chỉ vào con cá */}
        <View
          pointerEvents="none"
          style={[
            styles.tail,
            { left: tailX - TAIL / 2, backgroundColor: surface, borderColor: border },
            above ? { top: BOX_H - TAIL / 2 - 1, borderRightWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth } : { top: -TAIL / 2 + 1, borderLeftWidth: StyleSheet.hairlineWidth, borderTopWidth: StyleSheet.hairlineWidth },
          ]}
        />
        <View style={[styles.box, { backgroundColor: surface, borderColor: border, top: above ? 0 : TAIL, height: BOX_H }]}>
          {items.map((it, i) => (
            <Animated.View
              key={it.key}
              style={{
                width: ITEM_W,
                marginLeft: i ? GAP : 0,
                alignItems: "center",
                opacity: itemAnim[i].interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1], extrapolate: "clamp" }),
                transform: [
                  { translateY: itemAnim[i].interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) },
                  { scale: itemAnim[i].interpolate({ inputRange: [0, 1], outputRange: [0.5, 1] }) },
                ],
              }}
            >
              <Pressable
                disabled={it.disabled}
                onPress={() => act(it.key)}
                accessibilityRole="button"
                accessibilityLabel={it.key === "call" ? "Gọi thoại" : "Xem theo dõi"}
                accessibilityState={{ disabled: it.disabled }}
                style={({ pressed }) => ({ alignItems: "center", opacity: it.disabled ? 0.4 : pressed ? 0.8 : 1, transform: [{ scale: pressed ? 0.92 : 1 }] })}
              >
                <View style={[styles.circle, { backgroundColor: it.bg }]}>
                  <Ionicons name={it.icon} size={25} color="#ffffff" />
                </View>
                <Text numberOfLines={1} allowFontScaling={false} style={[styles.label, { color: colors.text }]}>{it.label}</Text>
              </Pressable>
            </Animated.View>
          ))}
        </View>
      </Animated.View>
    </View>
  );
});

export default PartnerActionBubble;

const styles = StyleSheet.create({
  dim: { backgroundColor: "rgba(0,0,0,0.12)" },
  wrap: { position: "absolute" },
  box: {
    position: "absolute",
    left: 0,
    right: 0,
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: PAD,
    paddingVertical: PAD,
    flexDirection: "row",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOpacity: 0.22,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10,
  },
  tail: { position: "absolute", width: TAIL, height: TAIL, transform: [{ rotate: "45deg" }], borderRadius: 2 },
  circle: { width: CIRCLE, height: CIRCLE, borderRadius: CIRCLE / 2, alignItems: "center", justifyContent: "center" },
  label: { marginTop: 6, fontSize: 11.5, fontWeight: "700", height: LABEL_H },
});
