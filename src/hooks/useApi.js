import { useCallback } from "react";

import { DEFAULT_TIMEOUT_MS, fetchWithTimeout } from "../config/api";

/**
 * Trả về hàm gọi API JSON: tự gắn token, giới hạn thời gian, ném Error với thông báo từ server.
 * options.timeoutMs: ghi đè thời gian chờ (0 = không giới hạn).
 */
export function useApi(token, apiBase, authFetch) {
  return useCallback(
    async (path, { timeoutMs = DEFAULT_TIMEOUT_MS, ...options } = {}) => {
      const res = await fetchWithTimeout(
        `${apiBase}${path}`,
        {
          ...options,
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...(options.headers || {}) },
        },
        timeoutMs,
        authFetch || fetch,
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof data?.detail === "string" ? data.detail : "Có lỗi xảy ra, bạn thử lại nhé.");
      return data;
    },
    [token, apiBase, authFetch],
  );
}
