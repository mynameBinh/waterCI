import { useCallback } from "react";

export function useApi(token, apiBase, authFetch) {
  return useCallback(
    async (path, options = {}) => {
      const doFetch = authFetch || fetch;
      const res = await doFetch(`${apiBase}${path}`, {
        ...options,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...(options.headers || {}) },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof data?.detail === "string" ? data.detail : "Có lỗi xảy ra, bạn thử lại nhé.");
      return data;
    },
    [token, apiBase, authFetch],
  );
}
