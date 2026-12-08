// Nút / thẻ co nhẹ khi chạm rồi bật lại (lò xo), tuỳ chọn rung. Chạy trên luồng UI (Reanimated) nên vẫn mượt khi JS bận.
// Dùng thay TouchableOpacity cho thẻ và nút chính:
//   <PressableScale onPress={...} haptic="tap" style={styles.card}>...</PressableScale>
// Props riêng: scaleTo (mặc định 0.96), haptic ("tap" | "press" | "select" | "success" | null), dimTo (độ mờ khi giữ, mặc định 1 = không mờ).
import { forwardRef, memo, useCallback } from "react";
import { Pressable } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from "react-native-reanimated";

import { useReduceMotion } from "../../hooks/useReduceMotion";
import { haptic as feedback } from "../../utils/feedback";

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

const SPRING_IN = { damping: 18, stiffness: 420, mass: 0.6 };
const SPRING_OUT = { damping: 12, stiffness: 260, mass: 0.7 };

const PressableScale = forwardRef(function PressableScale(
  { scaleTo = 0.96, dimTo = 1, haptic = null, onPress, onPressIn, onPressOut, style, disabled, children, accessibilityRole = "button", ...rest },
  ref,
) {
  const reduce = useReduceMotion();
  const scale = useSharedValue(1);
  const opacity = useSharedValue(1);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ scale: scale.value }],
  }));

  const handleIn = useCallback(
    (e) => {
      if (!reduce) scale.value = withSpring(scaleTo, SPRING_IN);
      if (dimTo < 1) opacity.value = withTiming(dimTo, { duration: 90 });
      onPressIn?.(e);
    },
    [reduce, scaleTo, dimTo, onPressIn, scale, opacity],
  );

  const handleOut = useCallback(
    (e) => {
      scale.value = reduce ? 1 : withSpring(1, SPRING_OUT);
      if (dimTo < 1) opacity.value = withTiming(1, { duration: 160 });
      onPressOut?.(e);
    },
    [reduce, dimTo, onPressOut, scale, opacity],
  );

  const handlePress = useCallback(
    (e) => {
      if (haptic && feedback[haptic]) feedback[haptic]();
      onPress?.(e);
    },
    [haptic, onPress],
  );

  return (
    <AnimatedPressable
      ref={ref}
      accessibilityRole={accessibilityRole}
      accessibilityState={disabled ? { disabled: true } : undefined}
      {...rest}
      disabled={disabled}
      onPressIn={handleIn}
      onPressOut={handleOut}
      onPress={onPress ? handlePress : undefined}
      style={[style, animatedStyle]}
    >
      {children}
    </AnimatedPressable>
  );
});

export default memo(PressableScale);
