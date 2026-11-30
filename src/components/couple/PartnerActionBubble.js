// =============================================================================
// PartnerActionBubble — bong bóng nổi cạnh con cá của người kia, kiểu menu nhanh của iOS.
//   • Hai nút dạng viên thuốc (icon + chữ nằm ngang): "Gọi" (xanh lá) cho mọi người; thêm "Theo dõi" khi canFollow.
//   • Gọn: cao ~52px (bản cũ ~94px + nhãn dưới) nên không còn bị khung cha (overflow hidden) cắt mất.
//   • Đuôi nhọn nằm đúng mép hộp, chỉ vào cá. Tự lật trên/dưới theo chỗ trống, kẹp trong mép khung.
//   • Hiện bằng spring nhẹ, các nút nảy so le. Chạm ra ngoài hoặc vuốt từ cạnh trái để đóng.
// Props: anchor { cx, top, h } toạ độ con cá so với khung chứa; containerW; headShift (px, mặc định 0: nếu cần dời thêm đuôi nhọn về phía giữa khung); containerH (KHÔNG bắt buộc, nhưng nên truyền
//   chiều cao khung chứa để bong bóng không bao giờ tràn ra ngoài); colors; canFollow; callDisabled; onCall; onFollow; onClose.
// =============================================================================
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { memo, useCallback, useEffect, useMemo, useRef } from "react";
import { Animated, Easing, Pressable, StyleSheet, Text, View } from "react-native";
import { EdgeSwipeDismiss } from "../EdgeSwipeModal";

const BTN_H = 40;
const PAD = 6;
const GAP = 6;
const BOX_H = BTN_H + PAD * 2;
const RADIUS = BOX_H / 2;
const TAIL = 12; // cạnh hình vuông xoay 45° làm đuôi
const PROTRUDE = Math.round(TAIL * 0.7071); // phần đuôi nhô ra khỏi hộp
const FISH_GAP = 4; // khoảng hở giữa chóp đuôi và cá
const WRAP_H = BOX_H + PROTRUDE;
const EDGE = 10;
const CALL_GREEN = "#34C759";

const PartnerActionBubble = memo(function PartnerActionBubble({ anchor, containerW, containerH, headShift = 0, colors, canFollow, callDisabled, onCall, onFollow, onClose }) {
  const items = useMemo(
    () => [
      { key: "call", icon: "call", label: "Gọi", w: 84, bg: CALL_GREEN, fg: "#ffffff", disabled: !!callDisabled },
      ...(canFollow ? [{ key: "follow", icon: "eye", label: "Theo dõi", w: 110, bg: colors.primary, fg: "#ffffff", disabled: false }] : []),
    ],
    [canFollow, callDisabled, colors.primary],
  );

  const W = PAD * 2 + items.reduce((s, it) => s + it.w, 0) + (items.length - 1) * GAP;
  const total = WRAP_H + FISH_GAP;
  const fitsAbove = anchor.top - total >= EDGE;
  const roomBelow = containerH ? containerH - (anchor.top + anchor.h) : Infinity;
  const fitsBelow = roomBelow - total >= EDGE;
  // ưu tiên phía trên; không đủ thì xuống dưới; cả hai đều chật thì chọn phía rộng hơn
  const above = fitsAbove || (!fitsBelow && anchor.top >= roomBelow);

  // Hai con cá quay mặt vào nhau -> đầu cá nằm lệch về phía con cá kia (vào giữa khung). Đuôi nhọn nhắm vào đầu, không phải tâm thân.
  const dir = containerW && anchor.cx > containerW / 2 ? -1 : 1;
  const aimX = anchor.cx + dir * headShift;
  const left = Math.max(EDGE, Math.min(aimX - W / 2, (containerW || W + EDGE * 2) - W - EDGE));
  let top = above ? anchor.top - FISH_GAP - WRAP_H : anchor.top + anchor.h + FISH_GAP;
  if (containerH) top = Math.max(EDGE, Math.min(top, containerH - WRAP_H - EDGE));
  const tailX = Math.max(RADIUS, Math.min(aimX - left, W - RADIUS));
  const boxTop = above ? 0 : PROTRUDE;
  const tailCenterY = above ? BOX_H : PROTRUDE; // tâm đuôi nằm đúng trên mép hộp
  const tailClipTop = above ? BOX_H - 1 : -1; // khung cắt đuôi: ôm đúng hàng viền 1px sát mép hộp + phần nhô ra ngoài (dư 1px phía chóp để không bị cùn)

  const appear = useRef(new Animated.Value(0)).current;
  const itemAnim = useMemo(() => items.map(() => new Animated.Value(0)), [items.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const closing = useRef(false);

  useEffect(() => {
    try { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); } catch { /* thiết bị không rung */ }
    const run = Animated.parallel([
      Animated.spring(appear, { toValue: 1, friction: 7, tension: 220, useNativeDriver: true }),
      ...itemAnim.map((v, i) => Animated.sequence([
        Animated.delay(50 + i * 50),
        Animated.spring(v, { toValue: 1, friction: 6, tension: 240, useNativeDriver: true }),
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
      onClose?.();
    },
    [onCall, onFollow, onClose],
  );

  const dy = above ? 10 : -10;
  const wrapAnim = {
    opacity: appear.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 1, 1], extrapolate: "clamp" }),
    transform: [
      { translateY: appear.interpolate({ inputRange: [0, 1], outputRange: [dy, 0] }) },
      { scale: appear.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) },
    ],
    transformOrigin: `${Math.round(tailX)}px ${above ? "100%" : "0%"}`, // phồng ra từ chỗ đuôi chạm cá
  };

  const surface = colors.card || "#1c2636";
  const border = colors.primaryBorder || colors.border || "rgba(255,255,255,0.16)";
  const mutedBg = "rgba(150,160,175,0.20)";
  const mutedFg = "rgba(200,208,220,0.55)";

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: appear }]} pointerEvents="box-none">
        <Pressable style={[StyleSheet.absoluteFill, styles.dim]} onPress={dismiss} accessibilityRole="button" accessibilityLabel="Đóng" />
      </Animated.View>

      <Animated.View style={[styles.wrap, { left, top, width: W, height: WRAP_H }, wrapAnim]} pointerEvents="box-none">
        <View style={[styles.box, { backgroundColor: surface, borderColor: border, top: boxTop, height: BOX_H }]}>
          {items.map((it, i) => {
            const bg = it.disabled ? mutedBg : it.bg;
            const fg = it.disabled ? mutedFg : it.fg;
            return (
              <Animated.View
                key={it.key}
                style={{
                  width: it.w,
                  marginLeft: i ? GAP : 0,
                  opacity: itemAnim[i].interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1], extrapolate: "clamp" }),
                  transform: [
                    { translateY: itemAnim[i].interpolate({ inputRange: [0, 1], outputRange: [6, 0] }) },
                    { scale: itemAnim[i].interpolate({ inputRange: [0, 1], outputRange: [0.8, 1] }) },
                  ],
                }}
              >
                <Pressable
                  disabled={it.disabled}
                  onPress={() => act(it.key)}
                  accessibilityRole="button"
                  accessibilityLabel={it.key === "call" ? "Gọi thoại" : "Xem theo dõi"}
                  accessibilityState={{ disabled: it.disabled }}
                  style={({ pressed }) => [styles.btn, { backgroundColor: bg, opacity: pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.95 : 1 }] }]}
                >
                  <Ionicons name={it.icon} size={18} color={fg} />
                  <Text numberOfLines={1} allowFontScaling={false} style={[styles.label, { color: fg }]}>{it.label}</Text>
                </Pressable>
              </Animated.View>
            );
          })}
        </View>

        {/* đuôi nhọn: vẽ SAU hộp và CẮT bằng khung overflow hidden chỉ giữ phần nhô ra ngoài + đúng 1px đường viền (để che vạch viền chỗ nối).
            Nửa hình thoi nằm trong hộp bị cắt bỏ -> không còn góc nhọn lòi lên đè vào nút. */}
        <View
          pointerEvents="none"
          style={{ position: "absolute", left: tailX - TAIL, width: TAIL * 2, top: tailClipTop, height: PROTRUDE + 2, overflow: "hidden" }}
        >
          <View
            style={[
              styles.tail,
              { left: TAIL / 2, top: tailCenterY - tailClipTop - TAIL / 2, backgroundColor: surface, borderColor: border },
              above ? { borderRightWidth: 1, borderBottomWidth: 1 } : { borderLeftWidth: 1, borderTopWidth: 1 },
            ]}
          />
        </View>
      </Animated.View>
      <EdgeSwipeDismiss onDismiss={dismiss} />
    </View>
  );
});

export default PartnerActionBubble;

const styles = StyleSheet.create({
  dim: { backgroundColor: "rgba(0,0,0,0.10)" },
  wrap: { position: "absolute" },
  box: {
    position: "absolute",
    left: 0,
    right: 0,
    borderRadius: RADIUS,
    borderWidth: 1,
    paddingHorizontal: PAD,
    paddingVertical: PAD,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOpacity: 0.3,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  tail: { position: "absolute", width: TAIL, height: TAIL, transform: [{ rotate: "45deg" }], borderRadius: 2 },
  btn: { height: BTN_H, borderRadius: BTN_H / 2, flexDirection: "row", alignItems: "center", justifyContent: "center" },
  label: { marginLeft: 6, fontSize: 14, fontWeight: "700", includeFontPadding: false },
});