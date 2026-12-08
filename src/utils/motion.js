// Tiện ích chuyển động cho code RN Animated, tôn trọng "Giảm chuyển động" của hệ điều hành.
import { Animated } from "react-native";

import { isReduceMotion } from "../hooks/useReduceMotion";

/**
 * Như Animated.loop, nhưng khi bật "Giảm chuyển động" thì vòng lặp kết thúc ngay (iterations = 0):
 * hình đứng yên ở trạng thái đầu, vẫn ghép được trong Animated.sequence / parallel như loop thường.
 */
export const motionLoop = (animation, config) =>
  Animated.loop(animation, isReduceMotion() ? { ...(config || {}), iterations: 0 } : config);

/** Thời lượng: giảm chuyển động -> 0 (nhảy thẳng tới trạng thái cuối). */
export const motionDuration = (ms) => (isReduceMotion() ? 0 : ms);
