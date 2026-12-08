import { useEffect, useRef } from "react";
import { AppState } from "react-native";

/**
 * Gọi `task` mỗi `intervalMs` khi `enabled` và app đang ở foreground.
 * - App xuống nền: dừng hẳn (không tốn pin / băng thông).
 * - App quay lại: chạy ngay một lần rồi tiếp tục chu kỳ.
 * - Không chồng lượt: lượt trước chưa xong thì bỏ qua lượt này.
 */
export function usePolling(task, intervalMs, enabled = true, { runImmediately = true } = {}) {
  const taskRef = useRef(task);
  taskRef.current = task;

  useEffect(() => {
    if (!enabled || !intervalMs) return undefined;
    let timer = null;
    let running = false;

    const run = async () => {
      if (running) return;
      running = true;
      try {
        await taskRef.current?.();
      } catch {
        // task tự xử lý lỗi; polling không được làm sập vòng lặp
      } finally {
        running = false;
      }
    };
    const start = () => {
      if (timer) return;
      timer = setInterval(run, intervalMs);
    };
    const stop = () => {
      if (timer) clearInterval(timer);
      timer = null;
    };

    if (AppState.currentState === "active" || AppState.currentState == null) {
      if (runImmediately) run();
      start();
    }
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        run();
        start();
      } else {
        stop();
      }
    });
    return () => {
      stop();
      sub.remove();
    };
  }, [enabled, intervalMs, runImmediately]);
}
