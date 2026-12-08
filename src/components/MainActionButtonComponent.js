import { LinearGradient } from "expo-linear-gradient";
import { memo, useEffect, useRef } from "react";
import {
  Animated,
  Image,
  Platform,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useTheme } from "../context/ThemeContext";
import ButtonDecoration from "./ButtonDecoration";
import PressableScale from "./shared/PressableScale";
import { useReduceMotion } from "../hooks/useReduceMotion";

// iOS giữ nguyên 148, Android thu nhỏ xuống 106
const BTN_SIZE = Platform.OS === "android" ? 130 : 148;
const ICON_SIZE = Platform.OS === "android" ? 52 : 64;
const MARGIN_VERTICAL = Platform.OS === "android" ? 12 : 35;
const MARGIN_TOP_LABEL = Platform.OS === "android" ? 10 : 20;
const LABEL_SIZE = Platform.OS === "android" ? 12 : 15;

const MainActionButtonComponent = memo(function MainActionButtonComponent({
  onOpen,
  disabled,
}) {
  const { colors, decorationKey } = useTheme();
  const gradient = disabled
    ? ["#cbd5e1", "#94a3b8"]
    : [colors.primaryLight, colors.primary];
  // Viền nút + tai: pastel nhạt ở Light, trầm đậm ở Dark (đã pha tông theo accent trong ThemeContext).
  // Khi đang disabled (xám) thì dùng viền trung tính để không bị "lạc tông".
  const borderCol = disabled ? colors.border : colors.primaryPale;
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const opacityAnim = useRef(new Animated.Value(0.6)).current;
  const reduce = useReduceMotion();

  useEffect(() => {
    if (disabled || reduce) return; // giảm chuyển động: bỏ vòng sóng lan liên tục

    pulseAnim.setValue(1);
    opacityAnim.setValue(0.6);

    const animation = Animated.loop(
      Animated.parallel([
        Animated.timing(pulseAnim, {
          toValue: 1.6,
          duration: 2000,
          useNativeDriver: true,
        }),
        Animated.timing(opacityAnim, {
          toValue: 0,
          duration: 2000,
          useNativeDriver: true,
        }),
      ]),
    );
    animation.start();
    return () => animation.stop();
  }, [disabled, reduce, pulseAnim, opacityAnim]);

  return (
    <View style={[styles.wrapper, { marginVertical: MARGIN_VERTICAL }]}>
      <View
        style={[styles.btnContainer, { width: BTN_SIZE, height: BTN_SIZE }]}
      >
        {!disabled && !reduce && (
          <Animated.View
            style={[
              styles.pulseRing,
              { width: BTN_SIZE, height: BTN_SIZE, borderRadius: BTN_SIZE / 2 },
              { borderColor: colors.primaryLight },
              { transform: [{ scale: pulseAnim }], opacity: opacityAnim },
            ]}
          />
        )}

        {/* ── Trang trí (tai thỏ / tai mèo / vương miện... chọn trong Profile) ── */}
        <ButtonDecoration
          type={decorationKey}
          size={BTN_SIZE}
          gradient={gradient}
          borderColor={borderCol}
          innerColor={disabled ? "#e2e8f0" : "#fae8f0"}
          accent={colors.primary}
          disabled={disabled}
        />

        <PressableScale
          onPress={onOpen}
          disabled={disabled}
          haptic="press"
          scaleTo={0.92}
          accessibilityLabel="Chụp ảnh uống nước"
          style={[styles.btnShadow, { shadowColor: colors.primary }]}
        >
          <LinearGradient
            colors={gradient}
            style={[
              styles.button,
              {
                width: BTN_SIZE,
                height: BTN_SIZE,
                borderRadius: BTN_SIZE / 2,
                borderColor: borderCol,
              },
            ]}
          >
            <Image
              source={require("../../assets/icons/camera.png")}
              style={[
                styles.iconImage,
                { width: ICON_SIZE, height: ICON_SIZE },
                disabled && styles.iconImageDisabled,
              ]}
              resizeMode="contain"
            />
          </LinearGradient>
        </PressableScale>
      </View>

      <Text
        style={[
          styles.label,
          {
            marginTop: MARGIN_TOP_LABEL,
            fontSize: LABEL_SIZE,
            color: colors.primaryText,
          },
          disabled && styles.labelDisabled,
        ]}
      >
        {disabled ? "ĐANG PHÂN TÍCH AI..." : "CHỤP ẢNH UỐNG NƯỚC"}
      </Text>
    </View>
  );
});

export default MainActionButtonComponent;

const styles = StyleSheet.create({
  wrapper: { alignItems: "center" },
  btnContainer: { justifyContent: "center", alignItems: "center" },
  pulseRing: { position: "absolute", borderWidth: 4, borderColor: "#38BDF8" },

  btnShadow: {
    zIndex: 3,
    shadowColor: "#0ea5e9",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.4,
    shadowRadius: 20,
    elevation: 12,
  },
  button: {
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 4,
    borderColor: "#e0f2fe",
  },
  iconImage: { tintColor: "#ffffff" },
  iconImageDisabled: { tintColor: "#f1f5f9" },
  label: { fontWeight: "800", color: "#0ea5e9", letterSpacing: 0.5 },
  labelDisabled: { color: "#94a3b8" },
});