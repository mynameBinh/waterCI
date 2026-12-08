// Phản hồi rung dùng chung cho toàn app — mọi màn hình gọi cùng một bộ để cảm giác nhất quán.
//   haptic.tap()      chạm nhẹ: đổi tab, mở thẻ, bật/tắt
//   haptic.select()   bước chọn: kéo thanh trượt, chuyển lựa chọn
//   haptic.press()    hành động chính: bấm chụp, gửi
//   haptic.success()  hoàn tất: lưu check-in, xong mục tiêu, đủ ngày
//   haptic.warning() / haptic.error()
// Máy không hỗ trợ (web, giả lập...) thì im lặng bỏ qua, không bao giờ ném lỗi.
import * as Haptics from "expo-haptics";
import { Platform } from "react-native";

const enabled = Platform.OS === "ios" || Platform.OS === "android";

const fire = (fn) => {
  if (!enabled) return;
  try {
    const p = fn();
    if (p && typeof p.catch === "function") p.catch(() => {});
  } catch {
    // bỏ qua: rung chỉ là phần trang trí
  }
};

// Thanh trượt gọi rất dày -> giới hạn tần suất để rung "tách tách" chứ không ù liên tục
let lastSelect = 0;
const SELECT_GAP_MS = 45;

export const haptic = {
  tap: () => fire(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)),
  press: () => fire(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)),
  heavy: () => fire(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy)),
  select: () => {
    const now = Date.now();
    if (now - lastSelect < SELECT_GAP_MS) return;
    lastSelect = now;
    fire(() => Haptics.selectionAsync());
  },
  success: () => fire(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)),
  warning: () => fire(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)),
  error: () => fire(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)),
};

export default haptic;
