// "Giảm chuyển động" của hệ điều hành (iOS: Trợ năng > Chuyển động; Android: Xoá hiệu ứng động).
// Một nguồn trạng thái chung cho cả app: đọc một lần, cập nhật khi người dùng đổi trong Cài đặt, mọi component
// dùng hook này đều render lại. Dùng cho cả code RN Animated lẫn Reanimated (useReducedMotion của Reanimated chỉ
// đọc lúc khởi động, không theo dõi thay đổi).
import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";

let current = false;
const listeners = new Set();
let started = false;

function start() {
  if (started) return;
  started = true;
  AccessibilityInfo.isReduceMotionEnabled?.()
    .then((v) => set(!!v))
    .catch(() => {});
  AccessibilityInfo.addEventListener?.("reduceMotionChanged", (v) => set(!!v));
}

function set(v) {
  if (v === current) return;
  current = v;
  listeners.forEach((fn) => fn(v));
}

start(); // đọc sẵn ngay khi module được nạp để isReduceMotion() đúng từ lần dùng đầu

/** Giá trị hiện tại, dùng được ngoài component (vd. trong hàm chạy animation). */
export const isReduceMotion = () => current;

export function useReduceMotion() {
  const [value, setValue] = useState(current);
  useEffect(() => {
    start();
    listeners.add(setValue);
    setValue(current);
    return () => {
      listeners.delete(setValue);
    };
  }, []);
  return value;
}

export default useReduceMotion;
