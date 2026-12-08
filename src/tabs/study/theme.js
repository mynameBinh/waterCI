// Màu giấy / mực, bảng màu theo theme, kích thước bố cục của tab Học tập
import { createContext, useContext } from "react";
import { Platform } from "react-native";

/* ───────────────────────── Token ───────────────────────── */
const PAPER = "#FBFCFE"; // giấy thẻ (luôn sáng, kể cả chế độ tối: là một vật thật)
const PAPER_INK = "#1E2633";
const PAPER_MUTED = "#6B7385";
const RULE = "#DCE6F4"; // dòng kẻ
const MARGIN = "#EFA7B2"; // đường lề đỏ
const HILITE = "#D4F36B"; // bút dạ quang
const PEN_RED = "#D9412F";
const RING = "#AEB7C2";
const LINE = 26; // khoảng cách dòng kẻ = lineHeight chữ viết trên giấy
const SERIF = Platform.select({ ios: "Georgia", android: "serif", default: "serif" });
const LETTERS = ["A", "B", "C", "D"];

const MODES = {
  vocab: { label: "Học từ vựng", icon: "albums-outline" },
  quiz: { label: "Tạo trắc nghiệm", icon: "checkbox-outline" },
};
const ORDER = ["vocab", "quiz"];
const GAP = 16;
const BTN_H = 210;
const PILL_H = 54;
const PILL_H_SMALL = 44;
const PILL_GAP = 10;
const DOCK_H = PILL_H + 18;
const DOCK_DROP = 35; // hạ 2 viên ngang xuống thêm -> khung nội dung cao hơn
const NIB = 14; // đầu nét dạ quang (mép răng cưa)

const tint = (hex, a) => hex + Math.round(a).toString(16).padStart(2, "0");
// pha 2 màu hex (t = tỉ lệ màu b) -> hex đặc (không trong suốt, để lỗ khoen trên thẻ giấy trùng đúng màu nền khung)
const mix = (a, b, t) => {
  const ok = (h) => /^#[0-9a-f]{6}/i.test(h || "");
  if (!ok(a) || !ok(b)) return a;
  const pa = parseInt(a.slice(1, 7), 16), pb = parseInt(b.slice(1, 7), 16);
  const ch = (sh) => Math.round(((pa >> sh) & 255) * (1 - t) + ((pb >> sh) & 255) * t);
  return "#" + [16, 8, 0].map((sh) => ch(sh).toString(16).padStart(2, "0")).join("");
};

// ── 2 màu của tab lấy từ theme người dùng (không cố định) ──
// Từ vựng = màu chủ đạo của theme; Trắc nghiệm = cùng độ đậm / độ rực nhưng lệch sắc độ 40° (màu "hàng xóm", luôn hợp nhau).
// Độ sáng được giới hạn để chữ trắng trên nút luôn đọc được (theme vàng / cam nhạt vẫn rõ).
const hexToHsl = (hex) => {
  const n = parseInt(hex.slice(1, 7), 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const sat = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, sat, l];
};
const hslToHex = (h, sat, l) => {
  const k = (n) => (n + h / 30) % 12;
  const a = sat * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return "#" + [f(0), f(8), f(4)].map((x) => Math.round(x * 255).toString(16).padStart(2, "0")).join("");
};
// độ tương phản với chữ trắng (WCAG): hạ độ sáng tới khi chữ trắng trên nút đọc rõ (>= 3.6 cho chữ to, đậm)
const contrastWithWhite = (hex) => {
  const n = parseInt(hex.slice(1, 7), 16);
  const lin = (c) => (c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return 1.05 / (L + 0.05);
};
const readable = (h, sat, l) => {
  let L = Math.min(l, 0.55);
  let hex = hslToHex(h, sat, L);
  while (contrastWithWhite(hex) < 3.6 && L > 0.25) hex = hslToHex(h, sat, (L -= 0.02));
  return hex;
};
// Màu tự tính (dự phòng cho theme mới chưa có trong STUDY_PALETTES).
const derivedAccents = (primary) => {
  const [h, sat, l] = hexToHsl(/^#[0-9a-f]{6}/i.test(primary || "") ? primary : "#3b82f6");
  const S = Math.min(0.78, Math.max(0.4, sat));
  let h2 = (h + 35) % 360;
  if (h2 >= 50 && h2 <= 110) h2 = (h + 325) % 360;
  const v = readable(h, S, l);
  const q = readable(h2, S, l);
  return { vocab: { bg: v, fg: "#ffffff", ink: v }, quiz: { bg: q, fg: "#ffffff", ink: q } };
};

// Cặp màu chọn sẵn cho từng theme, riêng cho chế độ Sáng / Tối. Mỗi màu gồm:
//   bg  : nền nút    fg : chữ trên nút (đủ tương phản với bg)
//   ink : màu nhấn dùng làm chữ / viền trên nền thẻ của theme (sáng: đậm, tối: sáng hơn)
// Nút "Học từ vựng" dùng màu chính của theme, nút "Tạo trắc nghiệm" dùng màu đi kèm (hồng + be, biển + cát...).
const STUDY_PALETTES = {
  ocean: {
    light: { vocab: { bg: "#0284c7", fg: "#ffffff", ink: "#0369a1" }, quiz: { bg: "#ecd9b8", fg: "#5a4222", ink: "#9a6b34" } },
    dark: { vocab: { bg: "#1b6f9e", fg: "#eaf6fd", ink: "#67d8f5" }, quiz: { bg: "#c9a774", fg: "#2b1d0b", ink: "#dcbb88" } },
  },
  pink: {
    light: { vocab: { bg: "#db2777", fg: "#ffffff", ink: "#be185d" }, quiz: { bg: "#f1dfcd", fg: "#6b4434", ink: "#a46f52" } },
    dark: { vocab: { bg: "#b8245f", fg: "#fde7f1", ink: "#f9a8d4" }, quiz: { bg: "#d6bca3", fg: "#3a2418", ink: "#e2c8b0" } },
  },
  yellow: {
    light: { vocab: { bg: "#f2b632", fg: "#3b2604", ink: "#a16207" }, quiz: { bg: "#7a4a2a", fg: "#fff4e2", ink: "#7a4a2a" } },
    dark: { vocab: { bg: "#e0a526", fg: "#2a1a02", ink: "#f6c75a" }, quiz: { bg: "#9a6038", fg: "#fff1de", ink: "#d9a174" } },
  },
  green: {
    light: { vocab: { bg: "#15803d", fg: "#ffffff", ink: "#15803d" }, quiz: { bg: "#dcebd2", fg: "#2f4a2a", ink: "#4d7c3f" } },
    dark: { vocab: { bg: "#1f7a46", fg: "#eafff1", ink: "#6fdc98" }, quiz: { bg: "#a3c595", fg: "#16260f", ink: "#b8d8aa" } },
  },
  purple: {
    light: { vocab: { bg: "#7c3aed", fg: "#ffffff", ink: "#6d28d9" }, quiz: { bg: "#f3dfe6", fg: "#5e2a44", ink: "#a04f78" } },
    dark: { vocab: { bg: "#6a3fd1", fg: "#f3ecff", ink: "#c4b5fd" }, quiz: { bg: "#cfa6bb", fg: "#2c1220", ink: "#e3bfd1" } },
  },
  orange: {
    light: { vocab: { bg: "#d9510b", fg: "#ffffff", ink: "#c2410c" }, quiz: { bg: "#fbe3cc", fg: "#7a3412", ink: "#b45d22" } },
    dark: { vocab: { bg: "#c9520f", fg: "#fff3ea", ink: "#fdba74" }, quiz: { bg: "#e2b08a", fg: "#3a1a06", ink: "#efc4a2" } },
  },
};

// -> { vocab, quiz } (màu nhấn trên nền thẻ) + { vocabBg, vocabFg, quizBg, quizFg } (nút) + { vocabPaper, quizPaper } (trên giấy trắng)
const studyAccents = (accentKey, isDark, primary) => {
  const set = STUDY_PALETTES[accentKey];
  const pal = set ? set[isDark ? "dark" : "light"] : derivedAccents(primary);
  const paper = set ? set.light : pal; // giấy luôn trắng -> dùng màu đậm của bản Sáng
  return {
    vocab: pal.vocab.ink,
    quiz: pal.quiz.ink,
    vocabBg: pal.vocab.bg,
    vocabFg: pal.vocab.fg,
    quizBg: pal.quiz.bg,
    quizFg: pal.quiz.fg,
    vocabPaper: paper.vocab.ink,
    quizPaper: paper.quiz.ink,
  };
};
const Accent = createContext({ ...studyAccents("ocean", false), frame: "#ffffff", paper: PAPER, rule: RULE });
const useAccent = () => useContext(Accent);

/* ───────────────────────── Khung "Hôm nay đã học": thanh tô dạ quang ───────────────────────── */
// Nước = sóng, Task = sọc chéo; Học tập = mỗi ngôn ngữ một hàng ô (mỗi ô = một từ), nét bút dạ quang tô dần qua các ô,
// cây bút chạy theo mép nét tô và khẽ nhún như đang tô. Xong cả ngày -> đóng dấu như trên sổ thẻ từ.
const TRACK_H = 30;

export { Accent, BTN_H, DOCK_DROP, DOCK_H, GAP, HILITE, LETTERS, LINE, MARGIN, mix, MODES, NIB, ORDER, PAPER, PAPER_INK, PAPER_MUTED, PEN_RED, PILL_GAP, PILL_H, PILL_H_SMALL, RING, RULE, SERIF, studyAccents, tint, TRACK_H, useAccent };
