// Cấu hình kết nối backend dùng chung cho toàn app.
// Đổi server: đặt `extra.apiBase` trong app.json (hoặc app.config.js) thay vì sửa từng file.
import Constants from "expo-constants";

const DEFAULT_API_BASE = "https://binhhn21-water-check-in-backend.hf.space";

export const API_BASE = (Constants.expoConfig?.extra?.apiBase || DEFAULT_API_BASE).replace(/\/+$/, "");

// Lời gọi JSON thường: đủ lâu cho các endpoint có AI, nhưng không để request treo vô hạn khi mạng chập chờn.
export const DEFAULT_TIMEOUT_MS = 60_000;
// Lời gọi nền (tự làm mới định kỳ): ngắn hơn chu kỳ polling để không chồng request.
export const POLL_TIMEOUT_MS = 12_000;

/**
 * fetch có giới hạn thời gian. Nếu người gọi đã truyền `signal` riêng (vd. luồng chat có nút Dừng)
 * hoặc timeoutMs <= 0 thì giữ nguyên hành vi fetch gốc.
 */
export async function fetchWithTimeout(url, options = {}, timeoutMs = DEFAULT_TIMEOUT_MS, fetchImpl = fetch) {
  if (options.signal || !timeoutMs || timeoutMs <= 0) return fetchImpl(url, options);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** URL ảnh thu nhỏ. Backend chỉ sinh một số cỡ cố định (xem THUMB_WIDTHS ở backend). */
export const THUMB_WIDTH = 480;
export const thumbUrl = (u, w = THUMB_WIDTH) => (u ? `${API_BASE}/api/thumb/${u.split("/").pop()}?w=${w}` : null);
