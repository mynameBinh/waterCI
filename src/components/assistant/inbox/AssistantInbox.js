// =============================================================================
// Hộp thư trợ lý: xếp hàng và hiện tin chưa đọc qua bong bóng của nút AI.
// =============================================================================
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";

// ── Hộp thư -> bong bóng chat của nút AI nổi ────────────────────────────────
export const INBOX_LABEL = {
  reminder: "Nhắc nhở",
  partner: "Tin nhắn từ người ấy",
  nudge: "Nhắc nhẹ",
  special: "Ngày đặc biệt",
  milestone: "Mốc bên nhau",
  weekly: "Bản tin tuần",
  save: "Gánh chuỗi",
  together: "Ngày bên nhau",
};
const INBOX_POLL_MS = 45000; // app đang mở: hỏi server xem có tin mới mỗi bấy nhiêu ms (ngoài ra còn hỏi ngay khi mở / quay lại app)
const INBOX_MAX_BUBBLES = 3; // một lần có nhiều tin: phát tối đa bấy nhiêu bong bóng, phần còn lại gộp thành một dòng "và N tin khác"
const BUBBLE_GAP_MS = 900; // nghỉ giữa hai bong bóng liên tiếp
const BUBBLE_STUCK_MS = 12000; // phòng khi nút nổi tự ẩn bong bóng mà không báo đóng: quá bấy nhiêu thì phát tin kế tiếp luôn
const inboxTime = (it) => Date.parse(it?.created_at || it?.ts || it?.at || "") || 0;

// Lấy tin hộp thư, xếp hàng, phát từng tin bằng showBubble(text, meta, tone, rawItem). Chỉ phát khi KHÔNG có bong bóng khác đang hiện
// (kết quả check-in, lý do AI từ chối... luôn được ưu tiên) và khung chat AI không mở (paused).
// Lúc bong bóng hiện chỉ GHI NHỚ cục bộ (AsyncStorage) để không phát lại; tin chỉ được đánh dấu "đã đọc" trên server khi người dùng
// mở nó (bấm bong bóng / bấm trong chuông) -> chuông vẫn đếm đúng số tin chưa xem.
// Trả về { items, unread, refresh, markRead } để AIChatModal vẽ chuông thông báo.
const BUBBLED_KEY = "inbox_bubbled_v1";
export const isInboxUnread = (it) => !(it?.read || it?.is_read || it?.read_at);

export function useInboxBubbles({ api, enabled = true, paused = false, bubble = null, showBubble }) {
  const [items, setItems] = useState([]);
  const queue = useRef([]); // [{ ids, text, meta, raw }]
  const seen = useRef(new Set()); // id đã xếp hàng trong phiên này -> không phát lại
  const bubbled = useRef(null); // Set id đã phát bong bóng (nạp từ AsyncStorage)
  const timer = useRef(null);
  const last = useRef({ text: "", at: 0 });
  const live = useRef({});
  live.current = { api, bubble, paused, showBubble };

  const loadBubbled = useCallback(async () => {
    if (bubbled.current) return bubbled.current;
    let ids = [];
    try {
      ids = JSON.parse((await AsyncStorage.getItem(BUBBLED_KEY)) || "[]");
    } catch {}
    bubbled.current = new Set(ids);
    return bubbled.current;
  }, []);

  const rememberBubbled = useCallback((ids) => {
    const set = bubbled.current || new Set();
    ids.forEach((id) => set.add(id));
    bubbled.current = set;
    AsyncStorage.setItem(BUBBLED_KEY, JSON.stringify([...set].slice(-200))).catch(() => {});
  }, []);

  const pump = useCallback(() => {
    clearTimeout(timer.current);
    if (!queue.current.length) return;
    const { bubble: cur, paused: hold, showBubble: show } = live.current;
    if (hold || !show) {
      timer.current = setTimeout(pump, 1500);
      return;
    }
    const stuck = !!cur && cur.text === last.current.text && Date.now() - last.current.at > BUBBLE_STUCK_MS;
    if (cur && !stuck) {
      timer.current = setTimeout(pump, 1500); // đang có bong bóng khác -> đợi nó tắt
      return;
    }
    const item = queue.current.shift();
    last.current = { text: item.text, at: Date.now() };
    show(item.text, item.meta, undefined, item.raw); // raw = tin gốc -> Dashboard biết bong bóng này là tin hộp thư
    rememberBubbled(item.ids); // KHÔNG gọi /api/inbox/read ở đây nữa
    if (queue.current.length) timer.current = setTimeout(pump, BUBBLE_GAP_MS + 1500);
  }, [rememberBubbled]);

  const load = useCallback(async () => {
    if (!enabled) return;
    try {
      const r = await live.current.api("/api/inbox?limit=30"); // lấy cả tin đã đọc cho chuông
      const all = (r?.items || []).filter((it) => it?.id != null);
      setItems(all);
      const done = await loadBubbled();
      let fresh = all.filter((it) => isInboxUnread(it) && !seen.current.has(it.id) && !done.has(it.id));
      if (!fresh.length) return;
      fresh.forEach((it) => seen.current.add(it.id));
      // phát tin cũ trước, tin mới sau
      fresh = fresh.every((it) => inboxTime(it)) ? [...fresh].sort((x, y) => inboxTime(x) - inboxTime(y)) : [...fresh].reverse();
      const toItem = (it) => ({
        ids: [it.id],
        raw: it,
        text: `${it.from ? `${it.from}: ` : ""}${it.text || ""}`.trim(),
        meta: INBOX_LABEL[it.kind] || "Thông báo",
      });
      const shown = fresh.slice(0, INBOX_MAX_BUBBLES).map(toItem);
      const rest = fresh.slice(INBOX_MAX_BUBBLES);
      queue.current.push(...shown.filter((x) => x.text));
      if (rest.length) queue.current.push({ ids: rest.map((it) => it.id), raw: null, text: `Và ${rest.length} tin mới khác`, meta: "Thông báo" });
      pump();
    } catch {
      /* offline: lần sau tự thử lại */
    }
  }, [enabled, pump, loadBubbled]);

  // đánh dấu đã đọc: cập nhật ngay trên máy (chuông giảm số) rồi báo server
  const markRead = useCallback((ids) => {
    if (!ids?.length) return;
    const set = new Set(ids);
    setItems((prev) => prev.map((it) => (set.has(it.id) ? { ...it, read: true } : it)));
    live.current.api?.("/api/inbox/read", { method: "POST", body: JSON.stringify({ ids }) }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!enabled) {
      queue.current = [];
      seen.current.clear();
      setItems([]);
      return undefined;
    }
    load();
    const id = setInterval(() => {
      if (AppState.currentState === "active") load();
    }, INBOX_POLL_MS);
    const sub = AppState.addEventListener("change", (st) => st === "active" && load());
    return () => {
      clearInterval(id);
      sub.remove();
      clearTimeout(timer.current);
    };
  }, [enabled, load]);

  // bong bóng vừa tắt / khung chat vừa đóng -> phát tin kế tiếp sau một nhịp nghỉ
  useEffect(() => {
    if (bubble || paused || !queue.current.length) return undefined;
    const t = setTimeout(pump, BUBBLE_GAP_MS); // timer riêng: dọn effect này không được huỷ vòng chờ của pump
    return () => clearTimeout(t);
  }, [bubble, paused, pump]);

  return { items, unread: items.filter(isInboxUnread).length, refresh: load, markRead };
}
