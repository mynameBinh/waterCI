// Tab "Học tập": học từ vựng hằng ngày + tạo trắc nghiệm bằng AI (backend: integrations/study.py).
//
// Ngôn ngữ thiết kế: đồ dùng học tập của học sinh.
//  - Từ vựng = sổ thẻ từ có khoen (単語帳): thẻ giấy kẻ dòng, lề đỏ, từ chính in chữ có chân như mục từ trong từ điển, mực xanh bút bi.
//  - Trắc nghiệm = phiếu tô trắc nghiệm: ô tròn A B C D, mực đỏ hồng như phiếu thi.
//  - Đáp án đúng được "tô dạ quang", đáp án sai bị gạch bằng bút đỏ.
//  Chuyển động chính duy nhất: bấm chọn chế độ -> thẻ to ở giữa biến thành viên ngang ở đáy, nhường chỗ cho khung nội dung.
//
// Từ vựng: tối đa 2 ngôn ngữ. Thêm ngôn ngữ qua 3 bước: ngôn ngữ -> trình độ theo chuẩn của tiếng đó (CEFR, JLPT, HSK, TOPIK...)
// -> số từ mỗi ngày (mặc định 10). Mỗi ngôn ngữ có sẵn một bộ từ của NGÀY (AI ra trước 00:00, backend lưu tiến độ).
// Đúng -> cất vào sổ, 3 ngày sau vào Ôn tập. Sai -> làm lại cuối phiên. Học xong bộ của mọi ngôn ngữ = một điều kiện để chuỗi +1.
import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as DocumentPicker from "expo-document-picker";
import { File as ExpoFile } from "expo-file-system";
import * as Haptics from "expo-haptics";
import { createContext, memo, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Alert,
  Animated,
  AppState,
  Easing,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";

import Svg, { Path } from "react-native-svg";

import { useTheme } from "../context/ThemeContext";
import { useApi } from "../hooks/useApi";
import { decodeJWT } from "../utils/jwt";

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
// Đáp án đúng = lựa chọn trùng với nghĩa (lớp an toàn thứ 2, backend cũng làm vậy): AI có lúc ghi số thứ tự lệch với nghĩa.
const normText = (t) =>
  String(t || "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/[\s.,;:!?"'()[\]…·\-–—/]+/g, " ")
    .trim();
const fixAnswer = (w) => {
  const m = normText(w.meaning);
  if (!m || !Array.isArray(w.options)) return w;
  let hit = w.options.map((o, k) => (normText(o) === m ? k : -1)).filter((k) => k >= 0);
  if (hit.length !== 1) {
    hit = w.options
      .map((o, k) => {
        const n = normText(o);
        return n && (n.includes(m) || m.includes(n)) ? k : -1;
      })
      .filter((k) => k >= 0);
  }
  return hit.length === 1 && hit[0] !== w.answer ? { ...w, answer: hit[0] } : w;
};
const PREFETCH = new Map(); // bộ từ hôm nay đã tải sẵn: key -> { promise, at } (lấy ra là xoá: tiến độ đổi sau mỗi phiên)
const PREFETCH_TTL = 10 * 60 * 1000;
const TODAY_POLL_MS = 2500; // bộ từ đang ra ở server: mấy giây hỏi lại một lần
const TODAY_WAIT_MS = 4 * 60 * 1000; // chờ tối đa chừng này rồi báo lỗi
const localDay = () => {
  const d = new Date(Date.now() + 7 * 3600 * 1000); // ngày theo giờ VN, khớp với backend
  return d.toISOString().slice(0, 10);
};
// Gợi ý nghĩa khi chọn sai mà không lộ đáp án: chữ cái đầu + số chữ, vd: Nghĩa bắt đầu bằng "s", 2 chữ
const meaningHint = (meaning = "") => {
  const first = String(meaning).split(/[,;(/]/)[0].trim();
  if (!first) return "";
  const n = first.split(/\s+/).filter(Boolean).length;
  return `Nghĩa bắt đầu bằng "${first[0].toLowerCase()}", ${n} chữ`;
};
// Ngày (giờ VN) hiện tại, tự đổi lúc 0 giờ và mỗi lần mở lại app -> tiến độ từ vựng về 0 như uống nước / task.
// tick: tăng mỗi lần app quay lại (để tải lại tiến độ, kể cả khi vẫn cùng ngày).
function useStudyDay() {
  const [state, setState] = useState(() => ({ day: localDay(), tick: 0 }));
  useEffect(() => {
    let timer;
    const arm = () => {
      clearTimeout(timer);
      const ms = 86400000 - ((Date.now() + 7 * 3600 * 1000) % 86400000) + 2000; // tới 0 giờ VN (+2s cho server kịp sang ngày)
      timer = setTimeout(() => {
        setState((s) => ({ day: localDay(), tick: s.tick + 1 }));
        arm();
      }, ms);
    };
    arm();
    const sub = AppState.addEventListener("change", (st) => {
      if (st !== "active") return;
      setState((s) => ({ day: localDay(), tick: s.tick + 1 }));
      arm(); // máy ngủ làm setTimeout trễ -> hẹn lại
    });
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, []);
  return state;
}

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
const tap = () => Haptics.selectionAsync().catch(() => {});

function useReduceMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled?.().then(setReduce).catch(() => {});
    const sub = AccessibilityInfo.addEventListener?.("reduceMotionChanged", setReduce);
    return () => sub?.remove?.();
  }, []);
  return reduce;
}

/* ───────────────────────── Giấy kẻ dòng ───────────────────────── */
const Paper = memo(function Paper({ children, style, ring, margin = true, lines = true, top = LINE + 14, holeColor, fill }) {
  const A = useAccent();
  const [h, setH] = useState(0);
  const count = lines && h ? Math.max(0, Math.floor((h - top) / LINE)) : 0;
  return (
    <View style={[styles.paperWrap, style]}>
      <View style={[styles.paper, fill && styles.flex, { backgroundColor: A.paper }]} onLayout={(e) => setH(e.nativeEvent.layout.height)}>
        {Array.from({ length: count }, (_, i) => (
          <View key={i} pointerEvents="none" style={[styles.rule, { top: top + i * LINE, backgroundColor: A.rule }]} />
        ))}
        {margin && <View pointerEvents="none" style={styles.marginLine} />}
        {ring && <View pointerEvents="none" style={[styles.hole, { backgroundColor: holeColor || A.frame }]} />}
        {children}
      </View>
      {ring && <View pointerEvents="none" style={styles.ring} />}
    </View>
  );
});

/* ───────────────────────── Nút bấm ───────────────────────── */
const PrimaryBtn = ({ label, icon, color, fg = "#fff", onPress, disabled, loading, style }) => (
  <TouchableOpacity
    activeOpacity={0.85}
    disabled={disabled || loading}
    onPress={onPress}
    accessibilityRole="button"
    accessibilityLabel={label}
    accessibilityState={{ disabled: !!(disabled || loading) }}
    style={[styles.primaryBtn, { backgroundColor: color, opacity: disabled ? 0.4 : 1 }, style]}
  >
    {loading ? <ActivityIndicator color={fg} /> : icon ? <Ionicons name={icon} size={17} color={fg} /> : null}
    <Text style={[styles.primaryBtnText, { color: fg }]}>{label}</Text>
  </TouchableOpacity>
);

const LineBtn = ({ label, icon, color, onPress, style }) => (
  <TouchableOpacity
    activeOpacity={0.75}
    onPress={onPress}
    accessibilityRole="button"
    accessibilityLabel={label}
    style={[styles.lineBtn, { borderColor: color }, style]}
  >
    {icon ? <Ionicons name={icon} size={16} color={color} /> : null}
    <Text style={[styles.lineBtnText, { color }]}>{label}</Text>
  </TouchableOpacity>
);

const BackLink = ({ label, onPress, colors }) => (
  <TouchableOpacity onPress={onPress} hitSlop={10} style={styles.backLink} accessibilityRole="button" accessibilityLabel={label}>
    <Ionicons name="chevron-back" size={18} color={colors.textMuted} />
    <Text style={[styles.backLinkText, { color: colors.textMuted }]}>{label}</Text>
  </TouchableOpacity>
);

/* ───────────────────────── Ô đáp án: ô tròn như phiếu tô ───────────────────────── */
const AnswerTile = memo(function AnswerTile({ i, text, state, dim, disabled, onPress, colors, accent, letter = true, compact }) {
  const press = useRef(new Animated.Value(1)).current;
  const to = (val) => Animated.spring(press, { toValue: val, friction: 7, tension: 220, useNativeDriver: true }).start();
  const right = state === "right";
  const wrong = state === "wrong";
  const bubbleFill = right ? PAPER_INK : wrong ? PEN_RED : "transparent";
  const bubbleLine = right ? PAPER_INK : wrong ? PEN_RED : accent;
  return (
    <Animated.View style={[styles.tileWrap, { opacity: dim ? 0.42 : 1, transform: [{ scale: press }] }]}>
      <Pressable
        disabled={disabled}
        onPress={onPress}
        onPressIn={() => to(0.96)}
        onPressOut={() => to(1)}
        accessibilityRole="button"
        accessibilityLabel={letter ? `Đáp án ${LETTERS[i]}: ${text}` : `Đáp án: ${text}`}
        accessibilityState={{ disabled: !!disabled, selected: right || wrong }}
        style={[
          styles.tile,
          compact && styles.tileCompact,
          {
            backgroundColor: right ? HILITE : colors.card,
            borderColor: right ? HILITE : wrong ? PEN_RED : colors.border,
          },
        ]}
      >
        {letter ? (
          <View style={[styles.bubble, { borderColor: bubbleLine, backgroundColor: bubbleFill }]}>
            <Text style={[styles.bubbleText, { color: right || wrong ? "#fff" : accent }]}>{LETTERS[i]}</Text>
          </View>
        ) : null}
        <Text
          style={[
            styles.tileText,
            !letter && styles.tileTextPlain,
            { color: right ? PAPER_INK : wrong ? PEN_RED : colors.text },
            wrong && styles.strike,
          ]}
          numberOfLines={compact ? 2 : 4}
          adjustsFontSizeToFit={compact}
        >
          {text}
        </Text>
        {!letter && (right || wrong) ? (
          <Ionicons name={right ? "checkmark-circle" : "close-circle"} size={20} color={right ? PAPER_INK : PEN_RED} style={styles.tileMark} />
        ) : null}
      </Pressable>
    </Animated.View>
  );
});

// Vùng co giãn lấp chỗ trống; chỉ cho cuộn khi nội dung thật sự dài hơn chỗ (máy màn nhỏ)
function FitBox({ children }) {
  const [boxH, setBoxH] = useState(0);
  const [contentH, setContentH] = useState(0);
  const over = boxH > 0 && contentH > boxH + 1;
  return (
    <View style={styles.flex} onLayout={(e) => setBoxH(e.nativeEvent.layout.height)}>
      <ScrollView
        scrollEnabled={over}
        bounces={false}
        showsVerticalScrollIndicator={over}
        onContentSizeChange={(_, h) => setContentH(h)}
      >
        {children}
      </ScrollView>
    </View>
  );
}

/* ───────────────────────── Một phiên luyện (dùng chung cho từ vựng + trắc nghiệm) ───────────────────────── */
// Hết lượt mà còn câu sai thì làm lại các câu sai tới khi đúng hết.
// onAnswer(item, correct, round): round 0 = lượt đầu. renderPrompt(item) vẽ phần đề. renderNote(item, correct, picked) -> chữ dưới đáp án.
// noRetry: hết lượt thì xong luôn (không bắt làm lại câu sai).
// Làm tiếp đề dở: start / onProgress dùng { idx, right, round, queue, wrongs } (queue, wrongs = số thứ tự câu trong items).
function PracticeRunner({ items, title, renderPrompt, renderNote, onAnswer, onExit, colors, accent, btnBg, btnFg, doneActions, autoNextOnRight, letters = true, doneNote, revealOnWrong = true, onComplete, fixed, noRetry, start, onProgress }) {
  const pickIdx = (list) => (Array.isArray(list) ? list.map((i) => items[i]).filter(Boolean) : null);
  const [queue, setQueue] = useState(() => (start?.round > 0 && pickIdx(start.queue)?.length ? pickIdx(start.queue) : items));
  const [idx, setIdx] = useState(() => start?.idx || 0);
  const [picked, setPicked] = useState(null);
  const [round, setRound] = useState(() => (start?.round > 0 && pickIdx(start.queue)?.length ? start.round : 0));
  const wrongs = useRef(pickIdx(start?.wrongs) || []);
  // dừng đúng lúc vừa hết lượt mà còn câu sai -> mở lại ở màn "làm lại câu sai"
  const [phase, setPhase] = useState(() => (idx >= queue.length && wrongs.current.length ? "retry" : "play")); // play | retry | done
  const firstRight = useRef(start?.right || 0);
  const save = (st) =>
    onProgress?.({
      right: firstRight.current,
      wrongs: wrongs.current.map((w) => items.indexOf(w)),
      ...st,
    });
  const anim = useRef(new Animated.Value(1)).current;
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  const item = queue[idx];
  const slideIn = useCallback(() => {
    anim.setValue(0);
    Animated.timing(anim, { toValue: 1, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [anim]);

  const next = useCallback(() => {
    clearTimeout(timer.current);
    pickedRef.current = null;
    setPicked(null);
    save({ idx: idx + 1, round, queue: queue.map((w) => items.indexOf(w)) });
    if (idx + 1 < queue.length) setIdx(idx + 1);
    else if (wrongs.current.length && !noRetry) setPhase("retry");
    else if (onComplete) return onComplete(firstRight.current, items.length); // phần tiếp theo do màn cha vẽ (flashcard tổng kết)
    else setPhase("done");
    slideIn();
  }, [idx, queue, slideIn, onComplete, items, noRetry, round, onProgress]); // eslint-disable-line react-hooks/exhaustive-deps

  const pickedRef = useRef(null); // state chưa kịp cập nhật khi bấm rất nhanh -> chặn bằng ref
  const pick = (k) => {
    if (pickedRef.current === idx || picked !== null || !item) return;
    pickedRef.current = idx;
    const correct = k === item.answer;
    setPicked(k);
    Haptics.notificationAsync(correct ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Error).catch(() => {});
    if (correct && round === 0) firstRight.current += 1;
    if (!correct) wrongs.current.push(item);
    onAnswer?.(item, correct, round);
    if (correct && autoNextOnRight) timer.current = setTimeout(next, 1200);
  };

  const startRetry = () => {
    tap();
    const q = wrongs.current;
    setQueue(q);
    wrongs.current = [];
    pickedRef.current = null;
    setIdx(0);
    setRound(round + 1);
    save({ idx: 0, round: round + 1, queue: q.map((w) => items.indexOf(w)) });
    setPhase("play");
    slideIn();
  };

  const animStyle = {
    opacity: anim,
    transform: [{ translateX: anim.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) }],
  };

  if (phase === "retry") {
    return (
      <Animated.View style={[styles.center, animStyle]}>
        <Text style={[styles.scoreBig, { color: PEN_RED }]}>{wrongs.current.length}</Text>
        <Text style={[styles.h2, { color: colors.text, textAlign: "center" }]}>
          {wrongs.current.length} câu chưa đúng, làm lại ngay để nhớ lâu hơn
        </Text>
        <PrimaryBtn label="Làm lại câu sai" icon="refresh" color={btnBg || accent} fg={btnFg} onPress={startRetry} />
      </Animated.View>
    );
  }
  if (phase === "done") {
    const total = items.length;
    const ratio = total ? firstRight.current / total : 0;
    return (
      <Animated.View style={[styles.center, animStyle]}>
        <Text style={[styles.scoreBig, { color: accent }]}>
          {firstRight.current}
          <Text style={[styles.scoreOf, { color: colors.textMuted }]}>/{total}</Text>
        </Text>
        <Text style={[styles.h2, { color: colors.text, textAlign: "center" }]}>
          {ratio >= 0.8 ? "Thuộc bài rồi đấy!" : ratio >= 0.5 ? "Ổn rồi, giữ nhịp này nhé" : "Lần sau sẽ tốt hơn"}
        </Text>
        <Text style={[styles.body, { color: colors.textMuted, textAlign: "center" }]}>Số câu đúng ngay lần đầu</Text>
        {doneNote}
        {doneActions}
      </Animated.View>
    );
  }
  if (!item) return null;
  const answered = picked !== null;
  const correct = answered && picked === item.answer;
  // fixed: khung cố định không cuộn, nút "Câu tiếp" giữ chỗ sẵn ở đáy để không đẩy phần tử nào xuống
  const Root = fixed ? View : ScrollView;
  const rootProps = fixed ? { style: styles.playFixed } : { contentContainerStyle: styles.playScroll, showsVerticalScrollIndicator: false };
  const noteBox = answered && (
    <View style={[styles.note, fixed && styles.noteFixed, { borderLeftColor: correct ? colors.text : PEN_RED }]}>
      <Text style={[styles.noteTitle, { color: correct ? colors.text : PEN_RED }]}>
        {correct
          ? "Đúng rồi"
          : !revealOnWrong
            ? "Chưa đúng, từ này sẽ quay lại cuối lượt"
            : letters
              ? `Chưa đúng, đáp án là ${LETTERS[item.answer]}`
              : "Chưa đúng"}
      </Text>
      {renderNote?.(item, correct, picked)}
    </View>
  );
  const showNext = answered && !(correct && autoNextOnRight);
  return (
    <Root {...rootProps}>
      <View style={styles.playHead}>
        <Text style={[styles.playTitle, { color: colors.textMuted }]} numberOfLines={1}>
          {round > 0 ? `Làm lại câu sai, ${idx + 1} trên ${queue.length}` : `${title}, ${idx + 1} trên ${queue.length}`}
        </Text>
        {onExit && (
          <TouchableOpacity onPress={onExit} hitSlop={10} accessibilityRole="button" accessibilityLabel="Dừng phiên học">
            <Text style={[styles.stopText, { color: colors.textMuted }]}>Dừng</Text>
          </TouchableOpacity>
        )}
      </View>
      <View style={styles.progressRow}>
        {queue.map((_, i) => (
          <View
            key={i}
            style={[
              styles.progressSeg,
              { backgroundColor: i < idx || (i === idx && answered) ? (round > 0 ? PEN_RED : accent) : colors.border },
            ]}
          />
        ))}
      </View>
      <Animated.View style={[fixed && styles.flex, animStyle]}>
        {renderPrompt(item, answered)}
        <View style={[styles.grid, fixed && styles.gridFixed]}>
          {item.options.slice(0, 4).map((o, k) => {
            let state = "idle";
            // revealOnWrong = false: chọn sai thì KHÔNG lộ đáp án đúng (từ sẽ quay lại cuối lượt để chọn lại)
            if (answered && k === item.answer && (revealOnWrong || picked === k)) state = "right";
            else if (answered && k === picked) state = "wrong";
            return (
              <AnswerTile
                key={k}
                i={k}
                text={o}
                state={state}
                dim={answered && state === "idle"}
                disabled={answered}
                onPress={() => pick(k)}
                colors={colors}
                accent={accent}
                letter={letters}
                compact={fixed}
              />
            );
          })}
        </View>
        {fixed ? <FitBox>{noteBox}</FitBox> : noteBox}
        {(fixed || showNext) && (
          <View pointerEvents={showNext ? "auto" : "none"} style={{ opacity: showNext ? 1 : 0 }}>
            <PrimaryBtn
              label={idx + 1 < queue.length ? "Câu tiếp" : "Xong lượt này"}
              color={btnBg || accent}
              fg={btnFg}
              onPress={next}
              disabled={!showNext}
              style={fixed && styles.primaryBtnFixed}
            />
          </View>
        )}
      </Animated.View>
    </Root>
  );
}

/* ───────────────────────── Thêm / sửa ngôn ngữ: 4 bước ───────────────────────── */
const STEP_TITLES = ["Bạn muốn học tiếng gì?", "Chọn trình độ", "Lấy từ vựng từ đâu?", "Mỗi ngày học bao nhiêu từ?"];
const FILE_TYPES = [
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-excel",
  "text/plain",
  "text/csv",
  "text/comma-separated-values",
  "image/*",
];
const FILE_MAX = 30 * 1024 * 1024;
const fileIcon = (name = "") =>
  /\.pdf$/i.test(name) ? "document-text-outline" : /\.(jpe?g|png|webp|heic)$/i.test(name) ? "image-outline" : /\.(xlsx?|csv)$/i.test(name) ? "grid-outline" : "document-outline";

// Thẻ chọn nguồn từ vựng (AI / file)
const SourceCard = ({ on, icon, title, desc, onPress, colors, A, children }) => (
  <TouchableOpacity
    activeOpacity={0.85}
    onPress={onPress}
    accessibilityRole="button"
    accessibilityState={{ selected: on }}
    accessibilityLabel={`${title}. ${desc}`}
    style={[styles.sourceCard, { borderColor: on ? A.vocab : colors.border, backgroundColor: on ? tint(A.vocab, 16) : colors.card }]}
  >
    <View style={[styles.sourceIcon, { backgroundColor: on ? A.vocabBg : tint(A.vocab, 18) }]}>
      <Ionicons name={icon} size={22} color={on ? A.vocabFg : A.vocab} />
    </View>
    <View style={styles.flex}>
      <Text style={[styles.sourceTitle, { color: colors.text }]}>{title}</Text>
      <Text style={[styles.sourceDesc, { color: colors.textMuted }]}>{desc}</Text>
      {children}
    </View>
    {on && <Ionicons name="checkmark-circle" size={22} color={A.vocab} />}
  </TouchableOpacity>
);

function SetupWizard({ catalog, counts, defaultCount, minCount = 10, maxCount = 50, taken, initial, onCancel, onSave, colors }) {
  const A = useAccent();
  const editing = !!initial?.language;
  const firstStep = editing ? 1 : 0;
  const [step, setStep] = useState(firstStep);
  const [language, setLanguage] = useState(initial?.language || null);
  const [level, setLevel] = useState(initial?.level || null);
  const [count, setCount] = useState(Math.max(minCount, initial?.daily_count || defaultCount));
  const [countText, setCountText] = useState(String(Math.max(minCount, initial?.daily_count || defaultCount)));
  const [source, setSource] = useState(initial?.source || "ai");
  const [file, setFile] = useState(null); // file mới chọn: { name, mime, uri, size }
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [err, setErr] = useState("");
  const pool = initial?.file_total || 0; // số từ đã lấy từ file trước đó
  const anim = useRef(new Animated.Value(1)).current;
  const lang = language ? catalog[language] : null;

  const goStep = (s) => {
    tap();
    anim.setValue(0);
    setStep(s);
    Animated.timing(anim, { toValue: 1, duration: 240, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  };
  const setCountSafe = (n) => {
    const v = Math.max(minCount, Math.min(maxCount, Math.round(n) || minCount));
    setCount(v);
    setCountText(String(v));
  };
  const typed = parseInt(countText, 10);
  const countErr =
    countText === "" || Number.isNaN(typed)
      ? `Nhập số từ, ít nhất ${minCount}`
      : typed < minCount
        ? `Ít nhất ${minCount} từ mỗi ngày để giữ chuỗi`
        : typed > maxCount
          ? `Tối đa ${maxCount} từ mỗi ngày`
          : "";

  const pickFile = async () => {
    setErr("");
    try {
      const res = await DocumentPicker.getDocumentAsync({ type: FILE_TYPES, copyToCacheDirectory: true, multiple: false });
      if (res.canceled) return;
      const a = res.assets?.[0];
      if (!a) return;
      if (a.size && a.size > FILE_MAX) {
        setErr(`"${a.name}" lớn quá 30MB, bạn chia nhỏ file rồi chọn lại nhé.`);
        return;
      }
      tap();
      setSource("file");
      setFile({ name: a.name || "tu-vung", mime: a.mimeType || "", uri: a.uri, size: a.size || 0 });
    } catch (e) {
      setErr(e?.message || "Không mở được file, bạn thử lại nhé.");
    }
  };

  const save = async () => {
    if (countErr) return;
    Keyboard.dismiss();
    setSaving(true);
    setErr("");
    setStatus("");
    try {
      await onSave({ language, level, daily_count: typed, source, file }, setStatus);
    } catch (e) {
      setErr(e.message);
      setStatus("");
      setSaving(false);
    }
  };

  const back = step > firstStep ? () => goStep(step - 1) : onCancel;
  return (
    <ScrollView contentContainerStyle={styles.panelScroll} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
      {back && <BackLink label={step > firstStep ? "Bước trước" : "Huỷ"} onPress={back} colors={colors} />}
      <View style={styles.stepBar}>
        {[0, 1, 2, 3].map((i) => (
          <View key={i} style={[styles.stepSeg, { backgroundColor: i <= step ? A.vocab : colors.border }]} />
        ))}
      </View>
      <Text style={[styles.stepCount, { color: colors.textMuted }]}>Bước {step + 1} trên 4</Text>
      <Text style={[styles.h1, { color: colors.text }]}>
        {step === 1 && lang ? `Trình độ ${lang.name.toLowerCase()}` : STEP_TITLES[step]}
      </Text>

      <Animated.View
        style={{ opacity: anim, transform: [{ translateX: anim.interpolate({ inputRange: [0, 1], outputRange: [20, 0] }) }] }}
      >
        {step === 0 && (
          <View style={styles.langGrid}>
            {Object.entries(catalog).map(([code, c]) => {
              const isTaken = taken.includes(code);
              const on = language === code;
              return (
                <TouchableOpacity
                  key={code}
                  disabled={isTaken}
                  activeOpacity={0.8}
                  onPress={() => {
                    if (language !== code) setLevel(null);
                    setLanguage(code);
                    goStep(1);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`${c.name}${isTaken ? ", đang học" : ""}`}
                  style={[
                    styles.langTile,
                    { borderColor: on ? A.vocab : colors.border, backgroundColor: on ? tint(A.vocab, 18) : colors.card },
                    isTaken && { opacity: 0.45 },
                  ]}
                >
                  <Text style={styles.langTileFlag}>{c.flag}</Text>
                  <Text style={[styles.langTileName, { color: colors.text }]} numberOfLines={2}>
                    {c.name.replace(/^Tiếng /, "")}
                  </Text>
                  <Text style={[styles.langTileNative, { color: colors.textMuted }]} numberOfLines={1}>
                    {isTaken ? "Đang học" : c.native}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        {step === 1 && lang && (
          <>
            <Text style={[styles.body, { color: colors.textMuted }]}>
              Theo thang {lang.scale}, từ dễ đến khó. Từ vựng, ví dụ và cách nhớ sẽ theo đúng trình độ bạn chọn.
            </Text>
            <View style={styles.list}>
              {lang.levels.map((lv) => {
                const on = level === lv.key;
                return (
                  <TouchableOpacity
                    key={lv.key}
                    activeOpacity={0.8}
                    onPress={() => {
                      setLevel(lv.key);
                      goStep(2);
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={`${lv.label}. ${lv.desc}`}
                    style={[
                      styles.levelRow,
                      { borderColor: on ? A.vocab : colors.border, backgroundColor: on ? tint(A.vocab, 18) : colors.card },
                    ]}
                  >
                    <Text style={[styles.levelKey, { color: on ? A.vocab : colors.text }]}>{lv.label}</Text>
                    <Text style={[styles.levelDesc, { color: colors.textMuted }]}>{lv.desc}</Text>
                    {on && <Ionicons name="checkmark" size={18} color={A.vocab} />}
                  </TouchableOpacity>
                );
              })}
            </View>
          </>
        )}

        {step === 2 && (
          <>
            <Text style={[styles.body, { color: colors.textMuted }]}>
              Từ nào bạn trả lời đúng sẽ được lưu lại, không ra lại nữa, và 3 ngày sau quay lại để ôn.
            </Text>
            <View style={styles.list}>
              <SourceCard
                on={source === "ai"}
                icon="sparkles-outline"
                title="AI tạo từ"
                desc="Mỗi ngày AI chọn từ mới đúng trình độ, không trùng từ đã học."
                onPress={() => {
                  tap();
                  setSource("ai");
                  goStep(3);
                }}
                colors={colors}
                A={A}
              />
              <SourceCard
                on={source === "file"}
                icon="document-attach-outline"
                title="Từ file của bạn"
                desc="Tải PDF, Word, Excel, ảnh chụp hoặc file chữ, tối đa 30MB. AI đọc và lấy từ vựng ra, mỗi ngày học dần."
                onPress={() => (file || pool ? (tap(), setSource("file")) : pickFile())}
                colors={colors}
                A={A}
              >
                {source === "file" && (file || pool > 0) && (
                  <View style={[styles.fileChip, { borderColor: colors.border }]}>
                    <Ionicons name={file ? fileIcon(file.name) : "albums-outline"} size={16} color={A.vocab} />
                    <Text style={[styles.fileChipText, { color: colors.text }]} numberOfLines={1}>
                      {file ? file.name : `Đã có ${pool} từ, còn ${initial?.file_left || 0} từ chưa học`}
                    </Text>
                    <TouchableOpacity onPress={pickFile} hitSlop={8} accessibilityRole="button" accessibilityLabel={file ? "Đổi file" : "Thêm file"}>
                      <Text style={[styles.fileChipAct, { color: A.vocab }]}>{file ? "Đổi" : "Thêm file"}</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </SourceCard>
            </View>
            {!!err && <Text style={[styles.err, { color: PEN_RED }]}>{err}</Text>}
            {source === "file" && (file || pool > 0) && (
              <PrimaryBtn label="Tiếp" icon="arrow-forward" color={A.vocabBg} fg={A.vocabFg} onPress={() => goStep(3)} />
            )}
          </>
        )}

        {step === 3 && (
          <>
            <Text style={[styles.body, { color: colors.textMuted }]}>
              {lang?.flag} {lang?.name}, {lang?.levels.find((l) => l.key === level)?.label},{" "}
              {source === "file" ? "từ file của bạn" : "AI tạo từ"}.{" "}
              {editing ? "Bộ từ hôm nay giữ nguyên, thay đổi áp dụng từ ngày mai." : "Bạn có thể đổi lại bất cứ lúc nào."}
            </Text>
            <View style={[styles.countInputRow, { borderColor: countErr ? PEN_RED : colors.border, backgroundColor: colors.card }]}>
              <TouchableOpacity
                onPress={() => (tap(), setCountSafe((Number.isNaN(typed) ? count : typed) - 1))}
                disabled={!Number.isNaN(typed) && typed <= minCount}
                hitSlop={8}
                style={styles.countStep}
                accessibilityRole="button"
                accessibilityLabel="Bớt một từ"
              >
                <Ionicons name="remove" size={22} color={colors.text} />
              </TouchableOpacity>
              <View style={styles.countInputMid}>
                <TextInput
                  value={countText}
                  onChangeText={(t) => setCountText(t.replace(/[^0-9]/g, "").slice(0, 3))}
                  onBlur={() => !countErr && setCountSafe(typed)}
                  keyboardType="number-pad"
                  returnKeyType="done"
                  maxLength={3}
                  selectTextOnFocus
                  style={[styles.countInput, { color: colors.text }]}
                  accessibilityLabel={`Số từ mỗi ngày, từ ${minCount} đến ${maxCount}`}
                />
                <Text style={[styles.countInputUnit, { color: colors.textMuted }]}>từ mỗi ngày</Text>
              </View>
              <TouchableOpacity
                onPress={() => (tap(), setCountSafe((Number.isNaN(typed) ? count : typed) + 1))}
                disabled={!Number.isNaN(typed) && typed >= maxCount}
                hitSlop={8}
                style={styles.countStep}
                accessibilityRole="button"
                accessibilityLabel="Thêm một từ"
              >
                <Ionicons name="add" size={22} color={colors.text} />
              </TouchableOpacity>
            </View>
            <Text style={[styles.small, { color: countErr ? PEN_RED : colors.textMuted }]}>
              {countErr || `Ít nhất ${minCount} từ mỗi ngày để giữ chuỗi, tối đa ${maxCount}.`}
            </Text>
            <View style={styles.countRow}>
              {counts.map((n) => {
                const on = typed === n;
                return (
                  <TouchableOpacity
                    key={n}
                    activeOpacity={0.8}
                    onPress={() => {
                      tap();
                      setCountSafe(n);
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={`${n} từ mỗi ngày`}
                    style={[styles.countTile, { borderColor: on ? A.vocabBg : colors.border, backgroundColor: on ? A.vocabBg : colors.card }]}
                  >
                    <Text style={[styles.countNum, { color: on ? A.vocabFg : colors.text }]}>{n}</Text>
                    <Text style={[styles.countUnit, { color: on ? A.vocabFg : colors.textMuted, opacity: on ? 0.8 : 1 }]}>từ</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            {!!err && <Text style={[styles.err, { color: PEN_RED }]}>{err}</Text>}
            <PrimaryBtn
              label={editing ? "Lưu thay đổi" : "Lưu và bắt đầu"}
              icon="checkmark"
              color={A.vocabBg} fg={A.vocabFg}
              disabled={!language || !level || !!countErr || (source === "file" && !file && !pool)}
              loading={saving}
              onPress={save}
            />
            {!!status && (
              <View style={styles.statusRow}>
                <ActivityIndicator size="small" color={A.vocab} />
                <Text style={[styles.small, styles.flex, { color: colors.textMuted }]}>{status}</Text>
              </View>
            )}
          </>
        )}
      </Animated.View>
    </ScrollView>
  );
}

/* ───────────────────────── Flashcard tổng kết: phải lật hết mới tính xong bộ từ hôm nay ───────────────────────── */
const HAN_LANGS = { zh: 1, ja: 1, ko: 1 };
const originLabel = (lang) => (HAN_LANGS[lang] ? "Hán tự" : "Gốc từ");
// Hán tự dạng "Không - Cảng": bộ cũ lưu "Tuy Nhiên" thì tách từng âm, viết hoa, nối " - "
const fmtOrigin = (lang, s) => {
  const t = String(s || "").trim();
  if (!t || !HAN_LANGS[lang] || /[-+(]/.test(t)) return t;
  return t
    .split(/\s+/)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(" - ");
};

// Một dòng "nhãn: nội dung" trong phần giải thích / mặt sau thẻ
// Mặt chữ từng chữ Hán / kanji: chữ to bên trái; bên phải là Hán tự (âm Hán Việt), đủ các bộ thủ / thành phần,
// cấu tạo của từng thành phần và các phần ghép lại ra nghĩa gì
const GLYPH_LANGS = ["zh", "ja"]; // có chữ Hán thật (tiếng Hàn viết Hangul)
const glyphsOf = (w) => (w.glyphs || []).filter((g) => Array.isArray(g.parts) && g.parts.length); // dạng cũ (chuỗi) bỏ qua
const GlyphHints = ({ glyphs, colors, accent }) => (
  <View style={styles.glyphList}>
    {glyphs.map((g, i) => (
      <View key={`${g.c}${i}`} style={[styles.glyphRow, { borderColor: colors.border }]}>
        <Text style={[styles.glyphChar, { color: accent }]}>{g.c}</Text>
        <View style={styles.flex}>
          <Text style={[styles.glyphLine, { color: colors.text }]}>
            <Text style={[styles.glyphKey, { color: colors.textMuted }]}>Hán tự </Text>
            {g.c}
            {g.han ? ` ${g.han}` : ""}
          </Text>
          <Text style={[styles.glyphLine, { color: colors.text }]}>
            <Text style={[styles.glyphKey, { color: colors.textMuted }]}>Bộ thủ </Text>
            {g.parts.map((p) => `${p.p} ${p.name || ""}${p.mean ? ` (${p.mean})` : ""}`.trim()).join("  ·  ")}
          </Text>
          <Text style={[styles.glyphKey, styles.glyphHead, { color: colors.textMuted }]}>Cấu tạo</Text>
          {g.parts
            .filter((p) => p.form)
            .map((p, k) => (
              <Text key={k} style={[styles.glyphLine, { color: colors.text }]}>
                <Text style={{ color: accent }}>{p.p}</Text>
                {`  ${p.form}`}
              </Text>
            ))}
          {!!g.how && (
            <Text style={[styles.glyphLine, styles.glyphHow, { color: colors.text }]}>
              <Text style={{ color: accent }}>→ </Text>
              {g.how}
            </Text>
          )}
        </View>
      </View>
    ))}
  </View>
);

const InfoRow = ({ label, children, color, labelColor, big }) => (
  <View style={styles.infoRow}>
    <Text style={[styles.infoLabel, { color: labelColor }]}>{label}</Text>
    <Text style={[styles.infoValue, big && styles.infoValueBig, { color }]}>{children}</Text>
  </View>
);

// browse: chỉ xem lại (mở từ thẻ ngôn ngữ đã xong) -> không bắt lật hết mới đi tiếp
// quiz: thẻ tổng ôn sau khi làm xong trắc nghiệm (word = mặt trước, meaning = ý cần nhớ), màu của phần trắc nghiệm
function FlashcardReview({ words, lang, colors, onFinish, reduceMotion, browse, quiz, startIdx = 0, onIndex }) {
  const Acc = useAccent();
  const A = quiz ? { ...Acc, vocabBg: Acc.quizBg, vocabFg: Acc.quizFg, vocabPaper: Acc.quizPaper } : Acc;
  const [idx, setIdx] = useState(Math.min(startIdx, Math.max(0, words.length - 1)));
  const [flipped, setFlipped] = useState(() => new Set(Array.from({ length: Math.min(startIdx, words.length) }, (_, i) => i)));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const flipX = useRef(new Animated.Value(1)).current; // co thẻ theo chiều ngang về 0 rồi mở ra mặt kia
  const slide = useRef(new Animated.Value(1)).current;
  const w = words[idx];
  const seen = flipped.has(idx);
  const allSeen = flipped.size >= words.length;
  const [showBack, setShowBack] = useState(false);

  const flipping = useRef(false);
  // Lật 2D (co ngang -> đổi mặt -> mở ra): không dùng rotateY + backfaceVisibility vì trên iOS / Android
  // kiến trúc mới mặt thẻ có thể biến mất hoặc mặt sau đè ngược lên mặt trước.
  const flip = () => {
    if (flipping.current) return;
    tap();
    if (!seen) setFlipped((s) => new Set(s).add(idx));
    if (reduceMotion) {
      setShowBack((b) => !b);
      return;
    }
    flipping.current = true;
    Animated.timing(flipX, { toValue: 0, duration: 130, easing: Easing.in(Easing.quad), useNativeDriver: true }).start(() => {
      setShowBack((b) => !b);
      Animated.timing(flipX, { toValue: 1, duration: 170, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(() => {
        flipping.current = false;
      });
    });
  };
  const go = (n) => {
    tap();
    flipX.stopAnimation();
    flipX.setValue(1);
    flipping.current = false;
    setShowBack(false);
    setIdx(n);
    onIndex?.(n);
    if (!reduceMotion) {
      slide.setValue(0);
      Animated.timing(slide, { toValue: 1, duration: 240, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    }
  };
  const finish = async () => {
    setBusy(true);
    setErr("");
    try {
      await onFinish();
    } catch (e) {
      setErr(e.message);
      setBusy(false);
    }
  };

  // backfaceVisibility không ẩn được view con trên iOS / Android (Fabric) -> mặt sau bị lật ngược đè lên mặt trước.
  // Ẩn hiện từng mặt bằng opacity theo góc: qua 90° thì đổi mặt.
  const faceStyle = [styles.flex, { transform: [{ scaleX: flipX }] }];
  const last = idx + 1 >= words.length;

  return (
    <View style={styles.cardsWrap}>
      <View style={styles.playHead}>
        <Text style={[styles.playTitle, { color: colors.textMuted }]} numberOfLines={1}>
          {browse
            ? `Ôn bộ hôm nay, thẻ ${idx + 1} trên ${words.length}`
            : quiz
              ? `Tổng ôn, đã lật ${flipped.size} trên ${words.length}`
              : `Lật hết thẻ để xong hôm nay, đã lật ${flipped.size} trên ${words.length}`}
        </Text>
      </View>
      <View style={styles.progressRow}>
        {words.map((_, i) => (
          <View
            key={i}
            style={[styles.progressSeg, { backgroundColor: flipped.has(i) ? A.vocabBg : i === idx ? A.rule : colors.border }]}
          />
        ))}
      </View>

      <Animated.View
        style={[
          styles.flex,
          { opacity: slide, transform: [{ translateX: slide.interpolate({ inputRange: [0, 1], outputRange: [28, 0] }) }] },
        ]}
      >
        <Pressable
          onPress={flip}
          style={styles.flex}
          accessibilityRole="button"
          accessibilityLabel={showBack ? `Mặt sau: ${w.word}, ${w.meaning}. Chạm để lật lại` : `${w.word}. Chạm để lật thẻ`}
        >
          {!showBack ? (
          <Animated.View pointerEvents="none" style={faceStyle}>
            <Paper ring fill style={styles.flex}>
              <View style={styles.cardFront}>
                <Text style={[styles.cardWord, quiz && styles.cardWordQuiz]} adjustsFontSizeToFit numberOfLines={quiz ? 4 : 2}>
                  {w.word}
                </Text>
                <View style={styles.cardHint}>
                  <Ionicons name="sync-outline" size={15} color={PAPER_MUTED} />
                  <Text style={styles.cardHintText}>Chạm để lật</Text>
                </View>
              </View>
            </Paper>
          </Animated.View>
          ) : (
          <Animated.View pointerEvents="none" style={faceStyle}>
            <Paper ring fill style={styles.flex}>
              <View style={styles.cardBack}>
                <Text style={styles.cardBackWord}>{w.word}</Text>
                {!!w.phonetic && <Text style={styles.phonetic}>{w.phonetic}</Text>}
                <View style={styles.cardInfo}>
                  {!!w.origin && (
                    <InfoRow label={originLabel(lang)} color={PAPER_INK} labelColor={PAPER_MUTED}>
                      {fmtOrigin(lang, w.origin)}
                    </InfoRow>
                  )}
                  <InfoRow label={quiz ? "Ghi nhớ" : "Dịch"} color={A.vocabPaper} labelColor={PAPER_MUTED} big>
                    {w.meaning}
                  </InfoRow>
                </View>
                {!!w.example && (
                  <View style={[styles.cardExample, { borderTopColor: A.rule }]}>
                    <Text style={styles.cardExampleText}>{w.example}</Text>
                    {!!w.example_phonetic && <Text style={styles.cardExampleRead}>{w.example_phonetic}</Text>}
                    {!!w.example_vi && <Text style={styles.cardExampleVi}>{w.example_vi}</Text>}
                  </View>
                )}
              </View>
            </Paper>
          </Animated.View>
          )}
        </Pressable>
      </Animated.View>

      {!!err && <Text style={[styles.err, { color: PEN_RED }]}>{err}</Text>}
      <View style={styles.cardNav}>
        <TouchableOpacity
          disabled={idx === 0}
          onPress={() => go(idx - 1)}
          accessibilityRole="button"
          accessibilityLabel="Thẻ trước"
          style={[styles.cardPrev, { borderColor: colors.border, opacity: idx === 0 ? 0.35 : 1 }]}
        >
          <Ionicons name="arrow-back" size={20} color={colors.text} />
        </TouchableOpacity>
        {last && (allSeen || browse) ? (
          <PrimaryBtn
            label={browse ? "Xong ôn tập" : quiz ? "Xong tổng ôn" : "Hoàn thành hôm nay"}
            icon="checkmark"
            color={A.vocabBg}
            fg={A.vocabFg}
            loading={busy}
            onPress={finish}
            style={styles.cardNext}
          />
        ) : (
          <PrimaryBtn
            label={seen || browse ? "Thẻ tiếp" : "Lật thẻ để đi tiếp"}
            color={A.vocabBg}
            fg={A.vocabFg}
            disabled={(!seen && !browse) || last}
            onPress={() => go(idx + 1)}
            style={styles.cardNext}
          />
        )}
      </View>
    </View>
  );
}

/* ───────────────────────── Một ngôn ngữ đang học: thẻ to, chạm cả thẻ để học bộ từ hôm nay ───────────────────────── */
// Tiến độ hôm nay = một vệt bút dạ quang kéo dọc dòng kẻ. Học xong thì một con dấu mực đỏ "đóng" xuống góc thẻ.
// celebrate: vừa học xong trong phiên trước -> thẻ mới vẽ lại vẫn cho dấu "đóng" xuống một lần.
// "HSK 3" đã có tên thang -> không ghép thêm "HSK"; "B1" -> "CEFR B1"
const levelText = (cat, key) => {
  const label = cat.levels.find((l) => l.key === key)?.label || key;
  return label.toUpperCase().startsWith(cat.scale.toUpperCase()) ? label : `${cat.scale} ${label}`;
};
const LanguageDeck = memo(function LanguageDeck({ item, cat, onLearn, onReview, onMore, onCards, onMenu, colors, reduceMotion, celebrate }) {
  const A = useAccent();
  const today = item.today || { ready: false, total: item.daily_count, done: 0, finished: false };
  const total = today.total || item.daily_count;
  const ratio = total ? Math.min(1, today.done / total) : 0;
  const fill = useRef(new Animated.Value(0)).current;
  const shine = useRef(new Animated.Value(0)).current; // vệt sáng chạy dọc phần đã học
  const stamp = useRef(new Animated.Value(today.finished && !celebrate ? 1 : 0)).current;
  const press = useRef(new Animated.Value(1)).current;
  const [trackW, setTrackW] = useState(0);
  const wasFinished = useRef(today.finished && !celebrate);

  useEffect(() => {
    if (reduceMotion) fill.setValue(ratio);
    else Animated.timing(fill, { toValue: ratio, duration: 650, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [ratio, fill, reduceMotion]);
  // vệt sáng lướt qua phần đã tô (chỉ khi đang học dở, tắt khi giảm chuyển động)
  const shining = !reduceMotion && ratio > 0 && !today.finished;
  useEffect(() => {
    if (!shining) return;
    shine.setValue(0);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(700),
        Animated.timing(shine, { toValue: 1, duration: 1300, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(shine, { toValue: 0, duration: 0, useNativeDriver: true }),
        Animated.delay(1400),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [shining, shine]);
  useEffect(() => {
    // dấu chỉ "đóng" lúc vừa xong (từ chưa xong -> xong); mở sổ khi đã xong từ trước thì dấu nằm sẵn
    if (today.finished && !wasFinished.current) {
      stamp.setValue(0);
      if (reduceMotion) stamp.setValue(1);
      else Animated.spring(stamp, { toValue: 1, friction: 5, tension: 140, useNativeDriver: true, delay: 350 }).start();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } else if (!today.finished) stamp.setValue(0);
    wasFinished.current = today.finished;
  }, [today.finished, stamp, reduceMotion]);

  const sink = (v) => !reduceMotion && Animated.spring(press, { toValue: v, friction: 7, tension: 220, useNativeDriver: true }).start();
  // Đã xong hôm nay: chạm thẻ -> hiện 2 lựa chọn song song (học thêm từ mới / mở flashcard ôn bộ hôm nay)
  const [choosing, setChoosing] = useState(false);
  const pop = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!today.finished) setChoosing(false);
  }, [today.finished]);
  const onPressDeck = () => {
    if (!today.finished) return onLearn();
    tap();
    if (choosing) return;
    setChoosing(true);
    pop.setValue(reduceMotion ? 1 : 0);
    if (!reduceMotion) Animated.spring(pop, { toValue: 1, friction: 7, tension: 160, useNativeDriver: true }).start();
  };
  const moreN = Math.max(10, item.daily_count || 10);
  const left = total - today.done;
  const learnedToday = (today.done || 0) + (today.extra || 0); // học thêm thì vượt mục tiêu, vd 20 / 10
  const status = today.finished
    ? `Xong, đã thuộc ${item.learned} từ`
    : today.answered
      ? "Lật thẻ tổng kết để xong"
      : today.done
        ? `Còn ${left} từ`
        : "Từ mới hôm nay";

  return (
    <Animated.View style={[styles.flex, { transform: [{ scale: press }] }]}>
      <Pressable
        style={styles.flex}
        onPress={onPressDeck}
        onPressIn={() => sink(0.98)}
        onPressOut={() => sink(1)}
        accessibilityRole="button"
        accessibilityLabel={`${cat.name}. ${status}. Chạm để ${today.finished ? "chọn học thêm hoặc mở flashcard" : "học"}`}
      >
        <Paper ring fill style={styles.deck}>
          <View style={styles.deckBody}>
            <View style={styles.deckTop}>
              <Text style={styles.deckFlag}>{cat.flag}</Text>
              <View style={styles.flex}>
                <Text style={styles.deckName} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
                  {cat.name}
                </Text>
                <View style={styles.deckSub}>
                  <Text style={styles.deckNative} numberOfLines={1}>
                    {cat.native}
                  </Text>
                  <Text style={[styles.levelChip, { borderColor: A.rule }]}>{levelText(cat, item.level)}</Text>
                </View>
                {item.source === "file" && (
                  <Text style={styles.deckSource} numberOfLines={1}>
                    {item.file_left > 0 ? `Từ file, còn ${item.file_left} từ chưa học` : "File đã học hết, AI ra từ bù"}
                  </Text>
                )}
              </View>
              <TouchableOpacity onPress={onMenu} hitSlop={12} accessibilityRole="button" accessibilityLabel={`Tuỳ chỉnh ${cat.name}`}>
                <Ionicons name="ellipsis-horizontal" size={20} color={PAPER_MUTED} />
              </TouchableOpacity>
            </View>

            <Text style={styles.deckBig}>
              <Text style={[styles.deckBigNum, { color: today.finished ? PAPER_INK : A.vocabPaper }]}>{learnedToday}</Text>
              <Text style={styles.deckBigOf}> / {total} từ hôm nay</Text>
            </Text>

            <View>
              <View style={[styles.deckTrack, { backgroundColor: A.rule }]} onLayout={(e) => setTrackW(e.nativeEvent.layout.width)}>
                <Animated.View
                  style={[
                    styles.deckInk,
                    { backgroundColor: A.vocabBg, width: fill.interpolate({ inputRange: [0, 1], outputRange: [0, trackW] }) },
                  ]}
                >
                  {shining && (
                    <Animated.View
                      pointerEvents="none"
                      style={[
                        styles.deckShine,
                        { transform: [{ translateX: shine.interpolate({ inputRange: [0, 1], outputRange: [-60, trackW] }) }, { skewX: "-20deg" }] },
                      ]}
                    />
                  )}
                </Animated.View>
              </View>
              <View style={styles.deckFoot}>
                <Text style={styles.deckStatus} numberOfLines={1}>
                  {status}
                </Text>
                {item.due > 0 && (
                  <TouchableOpacity
                    onPress={onReview}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={`Ôn ${Math.min(10, item.due)} từ đến hạn`}
                    style={styles.reviewChip}
                  >
                    <Ionicons name="refresh" size={14} color={PEN_RED} />
                    <Text style={styles.reviewChipText}>Ôn {Math.min(10, item.due)}</Text>
                  </TouchableOpacity>
                )}
                {!(today.finished && choosing) && (
                  <View style={[styles.deckGo, { backgroundColor: today.finished ? A.rule : A.vocabBg }]}>
                    <Ionicons name={today.finished ? "ellipsis-horizontal" : "arrow-forward"} size={20} color={today.finished ? PAPER_INK : A.vocabFg} />
                  </View>
                )}
              </View>
              {today.finished && choosing && (
                <Animated.View
                  style={[
                    styles.choiceRow,
                    { opacity: pop, transform: [{ translateY: pop.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }] },
                  ]}
                >
                  <TouchableOpacity
                    activeOpacity={0.85}
                    onPress={onMore}
                    accessibilityRole="button"
                    accessibilityLabel={`Học ${moreN} từ mới`}
                    style={[styles.choiceBtn, { backgroundColor: A.vocabBg }]}
                  >
                    <Ionicons name="add" size={18} color={A.vocabFg} />
                    <Text style={[styles.choiceText, { color: A.vocabFg }]} numberOfLines={1} adjustsFontSizeToFit>
                      {moreN} từ mới
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    activeOpacity={0.85}
                    onPress={onCards}
                    accessibilityRole="button"
                    accessibilityLabel="Mở flashcard để ôn bộ hôm nay"
                    style={[styles.choiceBtn, styles.choiceBtnLine, { borderColor: A.vocabBg }]}
                  >
                    <Ionicons name="albums-outline" size={18} color={PAPER_INK} />
                    <Text style={[styles.choiceText, { color: PAPER_INK }]} numberOfLines={1} adjustsFontSizeToFit>
                      Mở flashcard
                    </Text>
                  </TouchableOpacity>
                </Animated.View>
              )}
            </View>
          </View>
          {today.finished && (
            <Animated.View
              pointerEvents="none"
              style={[
                styles.stamp,
                {
                  opacity: stamp,
                  transform: [{ rotate: "-14deg" }, { scale: stamp.interpolate({ inputRange: [0, 1], outputRange: [1.8, 1] }) }],
                },
              ]}
            >
              <Ionicons name="checkmark" size={18} color={PEN_RED} />
              <Text style={styles.stampText}>Xong{"\n"}hôm nay</Text>
            </Animated.View>
          )}
        </Paper>
      </Pressable>
    </Animated.View>
  );
});

/* ───────────────────────── Khung TỪ VỰNG ───────────────────────── */
function VocabPanel({ api, colors, onLanguages, initialData, cacheKey, day, tick }) {
  const A = useAccent();
  const reduceMotion = useReduceMotion();
  // Có sẵn danh sách ngôn ngữ (tab đã tải ở màn hình đầu) -> hiện ngay, cập nhật ngầm, không chờ vòng quay.
  const hasInit = !!initialData?.catalog;
  const [view, setView] = useState(hasInit ? (initialData.languages.length ? "home" : "setup") : "loading"); // loading | error | home | setup | fetching | play
  const [data, setData] = useState(hasInit ? initialData : null);
  const [setup, setSetup] = useState(hasInit && !initialData.languages.length ? { initial: null } : null); // { initial } | null
  const busy = useRef(false);
  const [session, setSession] = useState(null);
  const [err, setErr] = useState("");
  const [peek, setPeek] = useState(null); // từ đang hiện phiên âm (mặc định ẩn, chỉ hiện khi bấm nút Phiên âm)
  const [allDone, setAllDone] = useState(false); // vừa học xong bộ hôm nay của mọi ngôn ngữ
  const moreRef = useRef(null); // lượt học thêm tải trước: { language, promise }
  const sentRef = useRef(new Set()); // từ học thêm đã gửi lưu (lượt làm lại câu sai không gửi trùng)
  const [celebrate, setCelebrate] = useState(null); // ngôn ngữ vừa học xong bộ hôm nay -> đóng dấu khi về sổ từ

  const load = useCallback(
    async (silent) => {
      if (!silent) setView("loading");
      try {
        const d = await api("/api/study/languages");
        setData(d);
        onLanguages?.(d);
        if (!silent) {
          if (d.languages.length) setView("home");
          else {
            setSetup({ initial: null });
            setView("setup");
          }
        }
        return d;
      } catch (e) {
        setErr(e.message);
        if (!silent) setView("error");
        return null;
      }
    },
    [api, onLanguages],
  );
  useEffect(() => {
    load(hasInit);
  }, [load]); // eslint-disable-line react-hooks/exhaustive-deps
  // Sang ngày mới / mở lại app: tải lại tiến độ (về 0 khi qua 0 giờ). Đang học dở thì để yên, về sổ từ sẽ tải lại.
  const viewRef = useRef(view);
  viewRef.current = view;
  const seen = useRef({ day, tick });
  useEffect(() => {
    const prev = seen.current;
    seen.current = { day, tick };
    if (prev.day === day && prev.tick === tick) return;
    const newDay = prev.day !== day;
    if (newDay) moreRef.current = null; // lượt học thêm tải sẵn hôm qua
    const v = viewRef.current;
    if (v === "home") load(true);
    else if (newDay && (v === "summary" || v === "error")) {
      setSession(null);
      setScore(null);
      load(true);
      setView("home");
    }
  }, [day, tick, load]);

  // ── Bộ từ hôm nay đã có sẵn trên server (AI ra từ trước 00:00). Vẫn tải trước khi mở sổ từ để chạm thẻ là vào học ngay;
  //    ngôn ngữ vừa thêm thì lần tải này cũng là lúc server cho AI ra bộ đầu tiên.
  const ckey = useCallback((language) => `${cacheKey}|${language}|${localDay()}`, [cacheKey]);
  // Bộ từ chưa có thì server cho AI ra ở luồng nền và trả ngay {pending}; app hỏi lại vài giây một lần bằng request ngắn
  // (một request chờ AI vài phút sẽ bị iOS / mạng cắt giữa chừng). Mất mạng thoáng qua thì thử lại, không báo lỗi ngay.
  const fetchToday = useCallback(
    async (language) => {
      const url = `/api/study/vocab/today?language=${encodeURIComponent(language)}&nowait=1`;
      const until = Date.now() + TODAY_WAIT_MS;
      let netFails = 0;
      for (;;) {
        let r;
        try {
          r = await api(url);
          netFails = 0;
        } catch (e) {
          // lỗi có lời từ server (vd AI ra hỏng) -> báo luôn; lỗi mạng -> thử lại vài lần
          if (!/network|fetch|timed? ?out/i.test(String(e?.message)) || ++netFails > 3) throw e;
        }
        if (r && !r.pending) return r;
        if (Date.now() > until) throw new Error("AI đang bận, bộ từ hôm nay chưa xong. Bạn thử lại sau ít phút nhé.");
        await new Promise((ok) => setTimeout(ok, TODAY_POLL_MS));
      }
    },
    [api],
  );
  const prefetch = useCallback(
    (language) => {
      const k = ckey(language);
      const c = PREFETCH.get(k);
      if (c && Date.now() - c.at < PREFETCH_TTL) return;
      const promise = fetchToday(language);
      promise.catch(() => PREFETCH.get(k)?.promise === promise && PREFETCH.delete(k));
      PREFETCH.set(k, { promise, at: Date.now() });
    },
    [ckey, fetchToday],
  );
  const takeToday = (language) => {
    const k = ckey(language);
    const c = PREFETCH.get(k);
    PREFETCH.delete(k);
    return c && Date.now() - c.at < PREFETCH_TTL ? c.promise.catch(() => fetchToday(language)) : fetchToday(language);
  };
  const dropPrefetch = (language) => {
    for (const k of [...PREFETCH.keys()]) if (k.startsWith(`${cacheKey}|${language}|`)) PREFETCH.delete(k);
  };
  useEffect(() => {
    if (view !== "home") return;
    data?.languages?.forEach((l) => !l.today?.finished && prefetch(l.language));
  }, [data, view, prefetch]);

  // cập nhật tiến độ trên thẻ ngay khi trả lời đúng (không chờ tải lại)
  const patchToday = (language, today) =>
    setData((d) =>
      d ? { ...d, languages: d.languages.map((l) => (l.language === language ? { ...l, today: { ...l.today, ...today } } : l)) } : d,
    );

  const start = async (lang, kind) => {
    if (busy.current) return; // bấm 2 lần liên tiếp -> chỉ chạy 1 lần
    busy.current = true;
    tap();
    setErr("");
    setAllDone(false);
    setCelebrate(null);
    setScore(null);
    setView("fetching");
    try {
      let words, day, all;
      if (kind === "review") {
        const d = await api(`/api/study/vocab/review?language=${encodeURIComponent(lang.language)}`);
        words = d.words || [];
        if (!words.length) throw new Error("Chưa có từ nào đến hạn ôn.");
      } else {
        const d = await takeToday(lang.language);
        day = d.day;
        if (kind === "cards") {
          // mở flashcard ôn lại bộ hôm nay (đã xong) -> chỉ xem, không bắt lật hết
          if (!d.words?.length) throw new Error("Chưa có bộ từ hôm nay.");
          const cards = d.words.map(fixAnswer);
          setSession({ kind, lang, day, words: cards, all: cards, key: Date.now() });
          setView("cards");
          return;
        }
        patchToday(lang.language, { ready: true, total: d.total, done: d.done, finished: d.finished });
        patchToday(lang.language, { answered: d.answered });
        if (!d.words?.length) throw new Error("AI chưa chuẩn bị được bộ từ hôm nay, thử lại sau ít phút.");
        all = d.words.map(fixAnswer);
        if (d.answered && !d.finished) {
          // đã trả lời đúng hết nhưng chưa lật thẻ tổng kết -> vào thẳng flashcard
          setSession({ kind, lang, day, words: all, all, key: Date.now() });
          setView("cards");
          return;
        }
        // chưa xong: chỉ học các từ còn lại; xong rồi: ôn lại cả bộ hôm nay
        words = d.finished ? d.words : d.words.filter((w) => !w.done);
      }
      setPeek(null);
      setSession({ kind, lang, day, words: words.map(fixAnswer), all, key: Date.now() });
      setView("play");
    } catch (e) {
      setErr(e.message);
      setView("home");
    } finally {
      busy.current = false;
    }
  };

  // Học thêm sau khi xong bộ hôm nay: một lượt đúng bằng số từ mỗi ngày (file trước, hết thì AI ra bù)
  const fetchMore = useCallback(
    (language, exclude = []) =>
      api("/api/study/vocab/more", { method: "POST", body: JSON.stringify({ language, exclude: exclude.slice(0, 200) }) }),
    [api],
  );
  const prefetchMore = useCallback(
    (language, exclude) => {
      if (moreRef.current?.language === language) return;
      const promise = fetchMore(language, exclude);
      promise.catch(() => {
        if (moreRef.current?.promise === promise) moreRef.current = null;
      });
      moreRef.current = { language, promise };
    },
    [fetchMore],
  );
  // Màn tổng kết: tải trước lượt học thêm để bấm "Tiếp tục" là vào học ngay
  useEffect(() => {
    if (view === "summary" && session && session.kind !== "review")
      prefetchMore(session.lang.language, (session.all || session.words).map((w) => w.word));
  }, [view, session, prefetchMore]);
  const startMore = async (lang) => {
    if (busy.current) return;
    busy.current = true;
    tap();
    setErr("");
    setAllDone(false);
    setScore(null);
    setView("fetching");
    try {
      const ready = moreRef.current?.language === lang.language ? moreRef.current.promise : null;
      moreRef.current = null;
      const d = await (ready || fetchMore(lang.language, (session?.all || session?.words || []).map((w) => w.word)));
      const words = (d.words || []).map(fixAnswer);
      if (!words.length) throw new Error("AI chưa ra được từ mới, thử lại sau ít phút.");
      sentRef.current = new Set();
      setPeek(null);
      setSession({ kind: "more", lang, words, all: words, key: Date.now() });
      setView("play");
    } catch (e) {
      setErr(e.message);
      setView("home");
    } finally {
      busy.current = false;
    }
  };

  const onAnswer = useCallback(
    (w, correct, round) => {
      if (!session) return;
      if (session.kind === "more") {
        if (!correct || sentRef.current.has(w.word)) return; // đúng mới lưu là đã thuộc (không ra lại, 3 ngày sau ôn)
        sentRef.current.add(w.word);
        const lg = session.lang.language;
        setData((d) =>
          d
            ? { ...d, languages: d.languages.map((l) => (l.language === lg ? { ...l, today: { ...l.today, extra: (l.today?.extra || 0) + 1 } } : l)) }
            : d,
        );
        const { word, meaning, phonetic, example, example_vi, origin, memo, options, answer } = w;
        api("/api/study/vocab/learned", {
          method: "POST",
          body: JSON.stringify({ language: session.lang.language, word, meaning, phonetic, example, example_vi, origin, memo, options, answer }),
        }).catch(() => sentRef.current.delete(w.word));
      } else if (session.kind === "learn") {
        if (!correct || w.done) return; // sai -> làm lại cuối phiên; từ đã xong (ôn lại bộ) -> không cần gửi
        api("/api/study/vocab/today/answer", {
          method: "POST",
          body: JSON.stringify({ language: session.lang.language, day: session.day, word: w.word, correct: true }),
        })
          .then((r) => patchToday(session.lang.language, { done: r.done, total: r.total, answered: r.answered }))
          .catch(() => {});
      } else if (round === 0) {
        api("/api/study/vocab/review/result", { method: "POST", body: JSON.stringify({ id: w.id, correct }) }).catch(() => {});
      }
    },
    [api, session],
  );

  const backHome = () => {
    load(true);
    setView("home");
  };

  const [score, setScore] = useState(null); // { right, total } số đúng ngay lần đầu của phiên vừa học
  const onPlayComplete = useCallback((right, total) => {
    setScore({ right, total });
    setView("cards");
  }, []);
  const completeToday = async () => {
    let r;
    try {
      r = await api("/api/study/vocab/today/complete", {
        method: "POST",
        body: JSON.stringify({ language: session.lang.language, day: session.day }),
      });
    } catch (e) {
      if (!/chưa trả lời đúng/i.test(String(e?.message))) throw e;
      // bộ hôm nay vừa được AI bù thêm từ (trước đó ra thiếu) -> về sổ từ học nốt
      dropPrefetch(session.lang.language);
      setErr("Bộ từ hôm nay vừa có thêm từ cho đủ số bạn chọn, học nốt nhé.");
      load(true);
      setView("home");
      return;
    }
    const wasFinished = data?.languages?.find((l) => l.language === session.lang.language)?.today?.finished;
    patchToday(session.lang.language, { finished: true, answered: true });
    if (!wasFinished) setCelebrate(session.lang.language);
    setAllDone(!!r.all_finished && !wasFinished);
    setView("summary");
  };

  const saveLanguage = async ({ language, level, daily_count, source, file }, setStatus) => {
    const isNew = !setup?.initial;
    await api(`/api/study/languages/${language}`, { method: "PUT", body: JSON.stringify({ level, daily_count, source }) });
    if (file) {
      setStatus?.("AI đang đọc file và lấy từ vựng, có thể mất khoảng một phút…");
      const data = await new ExpoFile(file.uri).base64();
      const r = await api(`/api/study/languages/${language}/file`, {
        method: "POST",
        body: JSON.stringify({ name: file.name, mime: file.mime, data }),
      });
      setStatus?.(`Đã lấy ${r.added} từ mới từ file, đang chuẩn bị bộ từ…`);
      if (r.failed_parts > 0)
        Alert.alert(
          "Chưa đọc hết file",
          `AI đọc lỗi ${r.failed_parts} trên ${r.parts} đoạn của file. Bạn tải lại đúng file đó để lấy nốt, từ đã có sẽ không bị trùng.`,
        );
    }
    dropPrefetch(language);
    const d = await load(true);
    setSetup(null);
    setView("home");
    const added = d?.languages.find((l) => l.language === language);
    if (added && isNew) start(added, "learn"); // vừa thêm mới -> vào học luôn
  };

  const openMenu = (item) => {
    const c = data.catalog[item.language];
    Alert.alert(c.name, undefined, [
      {
        text: "Đổi trình độ, nguồn từ hoặc số từ",
        onPress: () => {
          setSetup({ initial: item });
          setView("setup");
        },
      },
      {
        text: "Bỏ ngôn ngữ này",
        style: "destructive",
        onPress: () =>
          Alert.alert(
            `Bỏ ${c.name.toLowerCase()}?`,
            "Xoá hết từ đã học, lịch ôn, bộ từ và kho từ từ file của ngôn ngữ này. Không khôi phục được.",
            [
              { text: "Giữ lại", style: "cancel" },
              {
                text: "Xoá",
                style: "destructive",
                onPress: () => {
                  // Xoá trên màn hình ngay, server xoá sau; lỗi thì tải lại danh sách cho đúng
                  const left = data.languages.filter((l) => l.language !== item.language);
                  const next = { ...data, languages: left };
                  setData(next);
                  onLanguages?.(next);
                  dropPrefetch(item.language);
                  if (!left.length) {
                    setSetup({ initial: null });
                    setView("setup");
                  }
                  api(`/api/study/languages/${item.language}`, { method: "DELETE" })
                    .then(() => load(true))
                    .catch((e) => {
                      setErr(e.message);
                      load(true).then((d) => {
                        if (d?.languages.length) {
                          setSetup(null);
                          setView("home");
                        }
                      });
                    });
                },
              },
            ],
          ),
      },
      { text: "Đóng", style: "cancel" },
    ]);
  };

  if (view === "loading" || view === "fetching") {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={A.vocab} size="large" />
        <Text style={[styles.body, { color: colors.textMuted, marginTop: 12 }]}>
          {view === "fetching" ? "Đang mở bộ từ hôm nay" : "Đang mở sổ từ"}
        </Text>
      </View>
    );
  }
  if (view === "error") {
    return (
      <View style={styles.center}>
        <Ionicons name="cloud-offline-outline" size={40} color={colors.textMuted} />
        <Text style={[styles.body, { color: colors.textMuted, textAlign: "center" }]}>
          Không tải được sổ từ. Kiểm tra mạng rồi thử lại.
        </Text>
        <PrimaryBtn label="Thử lại" icon="refresh" color={A.vocabBg} fg={A.vocabFg} onPress={() => load()} />
      </View>
    );
  }
  if (view === "setup" && data) {
    return (
      <SetupWizard
        key={setup?.initial?.language || "new"}
        catalog={data.catalog}
        counts={data.counts}
        defaultCount={data.default_count}
        minCount={data.min_count || 10}
        maxCount={data.max_count || 50}
        taken={data.languages.map((l) => l.language).filter((c) => c !== setup?.initial?.language)}
        initial={setup?.initial}
        colors={colors}
        onCancel={
          data.languages.length
            ? () => {
                setSetup(null);
                setView("home");
              }
            : null
        }
        onSave={saveLanguage}
      />
    );
  }
  if (view === "cards" && session) {
    return (
      <FlashcardReview
        key={session.key}
        words={session.all || session.words}
        lang={session.lang.language}
        colors={colors}
        reduceMotion={reduceMotion}
        browse={session.kind === "cards"}
        onFinish={
          session.kind === "more" ? async () => setView("summary") : session.kind === "cards" ? async () => backHome() : completeToday
        }
      />
    );
  }
  if (view === "summary" && session) {
    const ratio = score?.total ? score.right / score.total : 1;
    const moreCount = Math.max(10, data?.languages.find((l) => l.language === session.lang.language)?.daily_count || session.words.length);
    return (
      <View style={styles.center}>
        {score ? (
          <>
            <Text style={[styles.scoreBig, { color: A.vocab }]}>
              {score.right}
              <Text style={[styles.scoreOf, { color: colors.textMuted }]}>/{score.total}</Text>
            </Text>
            <Text style={[styles.h2, { color: colors.text, textAlign: "center" }]}>
              {ratio >= 0.8 ? "Thuộc bài rồi đấy!" : ratio >= 0.5 ? "Ổn rồi, giữ nhịp này nhé" : "Lần sau sẽ tốt hơn"}
            </Text>
            <Text style={[styles.body, { color: colors.textMuted, textAlign: "center" }]}>Số câu đúng ngay lần đầu</Text>
          </>
        ) : (
          <Text style={[styles.h2, { color: colors.text, textAlign: "center" }]}>Đã lật hết thẻ hôm nay</Text>
        )}
        {allDone && (
          <View style={[styles.streakNote, { backgroundColor: tint(A.vocabBg, 0x26) }]}>
            <Ionicons name="flame" size={18} color={PEN_RED} />
            <Text style={[styles.streakNoteText, { color: colors.text }]}>
              Xong từ vựng hôm nay của mọi ngôn ngữ, đã tính vào chuỗi ngày.
            </Text>
          </View>
        )}
        {session.kind === "more" && (
          <Text style={[styles.body, { color: colors.textMuted, textAlign: "center" }]}>
            Đã học thêm {session.words.length} từ mới, 3 ngày sau sẽ có lượt ôn.
          </Text>
        )}
        <PrimaryBtn
          label={`Tiếp tục ${moreCount} từ mới`}
          icon="add"
          color={A.vocabBg}
          fg={A.vocabFg}
          onPress={() => startMore(session.lang)}
          style={styles.moreBtn}
        />
        <LineBtn label="Về sổ từ" color={colors.textMuted} onPress={backHome} style={styles.moreBack} />
      </View>
    );
  }
  if (view === "play" && session) {
    const cat = data.catalog[session.lang.language];
    return (
      <PracticeRunner
        key={session.key}
        items={session.words}
        title={
          session.kind === "review" ? `Ôn ${cat.name.toLowerCase()}` : session.kind === "more" ? `${cat.name}, từ mới thêm` : `${cat.name} hôm nay`
        }
        colors={colors}
        accent={A.vocab}
        btnBg={A.vocabBg}
        btnFg={A.vocabFg}
        letters={false}
        fixed
        onAnswer={onAnswer}
        onExit={backHome}
        renderPrompt={(w, answered) => (
          <Paper ring style={styles.flashcard}>
            <View style={[styles.flashBody, answered && styles.flashBodyDone]}>
              <Text style={[styles.headword, answered && styles.headwordDone]} adjustsFontSizeToFit numberOfLines={answered ? 1 : 2}>
                {w.word}
              </Text>
              {!!w.phonetic && (answered || peek === w.word) && <Text style={styles.phonetic}>{w.phonetic}</Text>}
              {!answered && <Text style={styles.ask}>Nghĩa của từ này là gì?</Text>}
            </View>
            {!!w.phonetic && !answered && (
              <TouchableOpacity
                onPress={() => {
                  tap();
                  setPeek((p) => (p === w.word ? null : w.word));
                }}
                hitSlop={8}
                style={[
                  styles.phoneticToggle,
                  { backgroundColor: A.paper, borderColor: A.rule },
                  peek === w.word && { borderColor: tint(A.vocabPaper, 70), backgroundColor: tint(A.vocabPaper, 14) },
                ]}
                accessibilityRole="switch"
                accessibilityState={{ checked: peek === w.word }}
                accessibilityLabel="Hiện phiên âm"
              >
                <Ionicons
                  name={peek === w.word ? "eye-outline" : "eye-off-outline"}
                  size={14}
                  color={peek === w.word ? A.vocabPaper : PAPER_MUTED}
                />
                <Text style={[styles.phoneticToggleText, { color: peek === w.word ? A.vocabPaper : PAPER_MUTED }]}>Phiên âm</Text>
              </TouchableOpacity>
            )}
          </Paper>
        )}
        revealOnWrong={session.kind === "review"}
        onComplete={session.kind !== "review" ? onPlayComplete : undefined}
        renderNote={(w, correct) =>
          correct ? (
            // Đúng: Hán Việt / gốc từ -> Phiên âm -> Dịch -> (Trung / Nhật) bộ thủ, cấu tạo -> ví dụ kèm phiên âm và tiếng Việt
            <>
              {!!w.origin && (
                <InfoRow label={originLabel(session.lang.language)} color={colors.text} labelColor={colors.textMuted}>
                  {fmtOrigin(session.lang.language, w.origin)}
                </InfoRow>
              )}
              {!!w.phonetic && (
                <InfoRow label="Phiên âm" color={colors.text} labelColor={colors.textMuted}>
                  {w.phonetic}
                </InfoRow>
              )}
              <InfoRow label="Dịch" color={colors.text} labelColor={colors.textMuted} big>
                {w.meaning}
              </InfoRow>
              {GLYPH_LANGS.includes(session.lang.language) && glyphsOf(w).length > 0 && (
                <GlyphHints glyphs={glyphsOf(w)} colors={colors} accent={A.vocabPaper} />
              )}
              {!!w.example && (
                <View style={[styles.example, { borderColor: colors.border }]}>
                  <Text style={[styles.exampleText, { color: colors.text }]}>{w.example}</Text>
                  {!!w.example_phonetic && (
                    <Text style={[styles.exampleRead, { color: colors.textMuted }]}>{w.example_phonetic}</Text>
                  )}
                  {!!w.example_vi && <Text style={[styles.exampleVi, { color: colors.textMuted }]}>{w.example_vi}</Text>}
                </View>
              )}
            </>
          ) : session.kind !== "review" ? (
            // Sai: không lộ nghĩa (sẽ chọn lại cuối lượt), chỉ đưa phiên âm + gợi ý giúp nhớ
            <>
              {!!w.phonetic && (
                <InfoRow label="Phiên âm" color={colors.text} labelColor={colors.textMuted} big>
                  {w.phonetic}
                </InfoRow>
              )}
              {!!w.origin && (
                <InfoRow label={originLabel(session.lang.language)} color={A.vocabPaper} labelColor={colors.textMuted} big>
                  {fmtOrigin(session.lang.language, w.origin)}
                </InfoRow>
              )}
              {/* Tiếng Trung / Nhật: gợi ý bằng mặt chữ, bộ thủ và cấu tạo từng chữ Hán */}
              {GLYPH_LANGS.includes(session.lang.language) && glyphsOf(w).length ? (
                <GlyphHints glyphs={glyphsOf(w)} colors={colors} accent={A.vocabPaper} />
              ) : (
                <>
              <InfoRow label="Gợi ý" color={colors.text} labelColor={colors.textMuted}>
                {w.memo || meaningHint(w.meaning)}
              </InfoRow>
              {!!w.memo && !!meaningHint(w.meaning) && (
                <InfoRow label="Nghĩa" color={colors.text} labelColor={colors.textMuted}>
                  {meaningHint(w.meaning)}
                </InfoRow>
              )}
              {!!w.example && (
                <View style={[styles.example, { borderColor: colors.border }]}>
                  <Text style={[styles.exampleText, { color: colors.text }]}>{w.example}</Text>
                  {!!w.example_phonetic && (
                    <Text style={[styles.exampleRead, { color: colors.textMuted }]}>{w.example_phonetic}</Text>
                  )}
                </View>
              )}
                </>
              )}
            </>
          ) : (
            // Ôn tập: sai thì hiện luôn nghĩa để nhớ lại
            <>
              {!!w.origin && (
                <InfoRow label={originLabel(session.lang.language)} color={colors.text} labelColor={colors.textMuted}>
                  {fmtOrigin(session.lang.language, w.origin)}
                </InfoRow>
              )}
              {!!w.phonetic && (
                <InfoRow label="Phiên âm" color={colors.text} labelColor={colors.textMuted}>
                  {w.phonetic}
                </InfoRow>
              )}
              <InfoRow label="Dịch" color={colors.text} labelColor={colors.textMuted} big>
                {w.meaning}
              </InfoRow>
              {!!w.memo && (
                <InfoRow label="Cách nhớ" color={colors.text} labelColor={colors.textMuted}>
                  {w.memo}
                </InfoRow>
              )}
            </>
          )
        }
        doneNote={
          allDone ? (
            <View style={[styles.streakNote, { backgroundColor: tint(HILITE, 0x55) }]}>
              <Ionicons name="flame" size={18} color={PEN_RED} />
              <Text style={[styles.streakNoteText, { color: colors.text }]}>
                Xong từ vựng hôm nay của mọi ngôn ngữ, đã tính vào chuỗi ngày.
              </Text>
            </View>
          ) : null
        }
        doneActions={<PrimaryBtn label="Về sổ từ" color={A.vocabBg} fg={A.vocabFg} onPress={backHome} />}
      />
    );
  }
  // home
  const langs = data?.languages || [];
  const finished = langs.filter((l) => l.today?.finished).length;
  // màn sổ từ cố định, không cuộn: tối đa 2 thẻ gọn + ô thêm ngôn ngữ vừa một khung
  return (
    <View style={styles.homeFixed}>
      <Text style={[styles.h1, { color: colors.text }]}>Sổ từ của bạn</Text>
      <Text style={[styles.body, { color: colors.textMuted }]} numberOfLines={2}>
        {langs.length && finished === langs.length
          ? "Hôm nay xong hết rồi. Bộ từ mới có lúc 0 giờ."
          : "Học xong mọi ngôn ngữ hôm nay để giữ chuỗi."}
      </Text>
      {!!err && <Text style={[styles.err, { color: PEN_RED }]}>{err}</Text>}
      <View style={styles.deckStack}>
      {langs.map((l) => (
        <LanguageDeck
          key={l.language}
          item={l}
          cat={data.catalog[l.language]}
          colors={colors}
          reduceMotion={reduceMotion}
          celebrate={celebrate === l.language}
          onLearn={() => start(l, "learn")}
          onReview={() => start(l, "review")}
          onMore={() => startMore(l)}
          onCards={() => start(l, "cards")}
          onMenu={() => openMenu(l)}
        />
      ))}
      {langs.length < (data?.max || 2) && (
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() => {
            tap();
            setSetup({ initial: null });
            setView("setup");
          }}
          accessibilityRole="button"
          accessibilityLabel="Thêm ngôn ngữ"
          style={[styles.addSlot, { borderColor: colors.border }]}
        >
          <Ionicons name="add" size={22} color={A.vocab} />
          <Text style={[styles.addText, { color: colors.text }]}>{langs.length ? "Thêm ngôn ngữ thứ hai" : "Thêm ngôn ngữ"}</Text>
        </TouchableOpacity>
      )}
      </View>
    </View>
  );
}

/* ───────────────────────── Khung TRẮC NGHIỆM ───────────────────────── */
// Nguồn: tự viết (chọn số câu hoặc để AI quyết) / file (AI ra đủ câu phủ hết nội dung).
// Đúng -> tự sang câu sau. Sai -> AI giảng lại, người dùng tự bấm "Câu tiếp". Xong hết -> tổng ôn bằng flashcard.
const QUIZ_COUNTS = [null, 5, 10, 15, 20]; // null = AI tự quyết
// Đề đang làm lưu TẠM trong máy (theo từng tài khoản): chuyển tab / tắt app rồi quay lại vẫn chọn làm tiếp được.
// Tách 3 khoá: đề (ghi 1 lần khi tạo), tiến độ (vài chục byte, ghi mỗi câu), lời AI giảng (ghi khi có lời mới).
// Giải phóng: làm xong tổng ôn / tạo đề mới / bỏ dở quá 7 ngày / đăng xuất (App.js xoá mọi khoá "study.quiz").
const QUIZ_PREFIX = "study.quiz";
const QUIZ_TTL = 7 * 24 * 3600 * 1000;
const quizKeys = (owner) => {
  const b = `${QUIZ_PREFIX}.v2:${owner || "_"}`;
  return { deck: `${b}:deck`, prog: `${b}:prog`, lect: `${b}:lect` };
};
const clearQuiz = (K) => AsyncStorage.multiRemove([K.deck, K.prog, K.lect]).catch(() => {});
const NO_PROG = { idx: 0, right: 0, round: 0, queue: null, wrongs: [], card: 0 };

// AI giảng khi chọn sai (gọi một lần mỗi câu, giữ lại nếu quay lại)
function QuizLecture({ api, q, picked, colors, cache, onSaved }) {
  const A = useAccent();
  const key = `${q.q}|${picked}`;
  const [text, setText] = useState(cache.current.get(key) || "");
  const [err, setErr] = useState("");
  const [n, setN] = useState(0);
  useEffect(() => {
    if (cache.current.get(key)) return;
    let alive = true;
    setErr("");
    api("/api/study/quiz/explain", {
      method: "POST",
      body: JSON.stringify({ q: q.q, options: q.options, answer: q.answer, picked, note: q.card?.back || null }),
    })
      .then((r) => {
        cache.current.set(key, r.text);
        onSaved?.();
        if (alive) setText(r.text);
      })
      .catch((e) => alive && setErr(e.message || "AI chưa giảng được"));
    return () => {
      alive = false;
    };
  }, [key, n]); // eslint-disable-line react-hooks/exhaustive-deps

  if (text) return <Text style={[styles.noteText, { color: colors.text }]}>{text}</Text>;
  if (err)
    return (
      <TouchableOpacity onPress={() => (tap(), setN((x) => x + 1))} accessibilityRole="button" accessibilityLabel="Thử giảng lại">
        <Text style={[styles.noteText, { color: PEN_RED }]}>{err}. Chạm để thử lại.</Text>
      </TouchableOpacity>
    );
  return (
    <View style={styles.statusRow}>
      <ActivityIndicator size="small" color={A.quiz} />
      <Text style={[styles.small, styles.flex, { color: colors.textMuted }]}>AI đang giảng lại câu này…</Text>
    </View>
  );
}

function QuizPanel({ api, colors, owner }) {
  const A = useAccent();
  const reduceMotion = useReduceMotion();
  const [view, setView] = useState("boot"); // boot | resume | input | loading | run
  const [stage, setStage] = useState("play"); // đề đang ở phần: play | cards | done
  const [prog, setProg] = useState(NO_PROG);
  const [source, setSource] = useState("text"); // text | file
  const [content, setContent] = useState("");
  const [count, setCount] = useState(null);
  const [file, setFile] = useState(null); // { name, mime, uri, size }
  const [quiz, setQuiz] = useState(null);
  const [err, setErr] = useState("");
  const lectures = useRef(new Map());
  const K = useMemo(() => quizKeys(owner), [owner]);

  useEffect(() => {
    let alive = true;
    AsyncStorage.removeItem(`${QUIZ_PREFIX}.v1`).catch(() => {}); // bản cũ (không theo tài khoản)
    AsyncStorage.multiGet([K.deck, K.prog, K.lect])
      .then(([[, deck], [, pg], [, lect]]) => {
        if (!alive) return;
        const d = deck ? JSON.parse(deck) : null;
        const p = pg ? JSON.parse(pg) : null;
        const fresh = p && Date.now() - (p.at || 0) < QUIZ_TTL;
        if (d?.quiz?.questions?.length && p && fresh && p.stage !== "done") {
          lectures.current = new Map(Object.entries(lect ? JSON.parse(lect) : {}));
          setQuiz(d.quiz);
          setStage(p.stage || "play");
          setProg({ ...NO_PROG, ...p.prog });
          setView("resume");
        } else {
          if (deck || pg) clearQuiz(K); // hết hạn / đã xong / thiếu dữ liệu -> giải phóng
          setView("input");
        }
      })
      .catch(() => alive && setView("input"));
    return () => {
      alive = false;
    };
  }, [K]);
  // Đề: chỉ ghi khi tạo đề / làm lại đề (quiz đổi). Tiến độ: ghi mỗi câu. Xong tổng ôn -> xoá hết.
  useEffect(() => {
    if (quiz) AsyncStorage.setItem(K.deck, JSON.stringify({ quiz })).catch(() => {});
  }, [quiz, K]);
  useEffect(() => {
    if (!quiz) return;
    if (stage === "done") clearQuiz(K);
    else AsyncStorage.setItem(K.prog, JSON.stringify({ stage, prog, at: Date.now() })).catch(() => {});
  }, [quiz, stage, prog, K]);
  const saveLectures = useCallback(() => {
    AsyncStorage.setItem(K.lect, JSON.stringify(Object.fromEntries(lectures.current))).catch(() => {});
  }, [K]);
  const onProgress = useCallback((st) => setProg((p) => ({ ...p, ...st })), []);
  const onCardIndex = useCallback((card) => setProg((p) => ({ ...p, card })), []);
  const unfinished = !!quiz && stage !== "done";

  const pickFile = async () => {
    setErr("");
    try {
      const res = await DocumentPicker.getDocumentAsync({ type: FILE_TYPES, copyToCacheDirectory: true, multiple: false });
      if (res.canceled) return;
      const a = res.assets?.[0];
      if (!a) return;
      if (a.size && a.size > FILE_MAX) {
        setErr(`"${a.name}" lớn quá 30MB, bạn chia nhỏ file rồi chọn lại nhé.`);
        return;
      }
      tap();
      setFile({ name: a.name || "tai-lieu", mime: a.mimeType || "", uri: a.uri, size: a.size || 0 });
    } catch (e) {
      setErr(e?.message || "Không mở được file, bạn thử lại nhé.");
    }
  };

  const create = async () => {
    Keyboard.dismiss();
    tap();
    setErr("");
    setView("loading");
    try {
      let r;
      if (source === "file") {
        const data = await new ExpoFile(file.uri).base64();
        r = await api("/api/study/quiz/file", { method: "POST", body: JSON.stringify({ name: file.name, mime: file.mime, data }) });
      } else {
        r = await api("/api/study/quiz", { method: "POST", body: JSON.stringify({ content: content.trim(), count }) });
      }
      const questions = (r.questions || []).filter((q) => Array.isArray(q.options) && q.options.length === 4);
      if (!questions.length) throw new Error("AI chưa ra được câu nào, bạn bấm tạo lại nhé.");
      if (r.failed_parts > 0)
        Alert.alert("Chưa đọc hết file", `AI đọc lỗi ${r.failed_parts} trên ${r.parts} phần của file, đề có thể thiếu một số ý. Bạn có thể tạo lại sau.`);
      lectures.current = new Map();
      AsyncStorage.removeItem(K.lect).catch(() => {});
      setQuiz({ title: r.title || "Trắc nghiệm", questions, key: Date.now() });
      setProg(NO_PROG);
      setStage("play");
      setView("run");
    } catch (e) {
      setErr(e.message);
      setView("input");
    }
  };
  const replay = () => {
    tap();
    setQuiz((z) => ({ ...z, key: Date.now() }));
    saveLectures(); // lời giảng của đề này dùng lại được khi làm lại
    setProg(NO_PROG);
    setStage("play");
    setView("run");
  };

  if (view === "boot") {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={A.quiz} />
      </View>
    );
  }
  if (view === "resume" && unfinished) {
    const n = quiz.questions.length;
    const retry = stage === "play" && prog.round > 0;
    const left = retry ? (prog.queue?.length || 0) - prog.idx : 0;
    const where =
      stage === "cards"
        ? `Đang tổng ôn, thẻ ${Math.min(prog.card + 1, n)} trên ${n}`
        : retry
          ? `Đang làm lại câu sai, còn ${Math.max(0, left)} câu`
          : prog.idx >= n && prog.wrongs?.length
            ? `Còn ${prog.wrongs.length} câu sai cần làm lại`
            : `Đã làm ${prog.idx} trên ${n} câu, đúng ${prog.right}`;
    const done = stage === "cards" ? prog.card : retry ? prog.idx : prog.idx;
    const of = retry ? prog.queue?.length || 1 : n;
    return (
      <ScrollView contentContainerStyle={styles.panelScroll} showsVerticalScrollIndicator={false}>
        <Text style={[styles.h1, { color: colors.text }]}>Đề đang làm dở</Text>
        <Paper style={styles.resumeCard} top={14 + LINE}>
          <Text style={styles.qText} numberOfLines={3}>
            {quiz.title}
          </Text>
          <Text style={[styles.resumeMeta, { color: PAPER_MUTED }]}>{where}</Text>
          <View style={[styles.resumeBar, { backgroundColor: A.rule }]}>
            <View
              style={[
                styles.resumeFill,
                { backgroundColor: A.quizBg, width: `${Math.min(100, Math.round((done / Math.max(1, of)) * 100))}%` },
              ]}
            />
          </View>
        </Paper>
        <PrimaryBtn label="Tiếp tục" icon="play" color={A.quizBg} fg={A.quizFg} onPress={() => (tap(), setView("run"))} />
        <LineBtn label="Tạo đề mới" color={A.quiz} onPress={() => (tap(), setView("input"))} style={styles.resumeNew} />
      </ScrollView>
    );
  }
  if (view === "loading") {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={A.quiz} size="large" />
        <Text style={[styles.body, { color: colors.textMuted, marginTop: 12, textAlign: "center" }]}>
          {source === "file" ? "AI đang đọc file và ra đề, file dài có thể mất 1 đến 2 phút" : "AI đang ra đề"}
        </Text>
      </View>
    );
  }
  if (view === "run" && quiz && stage === "play") {
    return (
      <PracticeRunner
        key={quiz.key}
        items={quiz.questions}
        start={prog}
        onProgress={onProgress}
        title={quiz.title}
        colors={colors}
        accent={A.quiz}
        btnBg={A.quizBg}
        btnFg={A.quizFg}
        autoNextOnRight
        onExit={() => setView("resume")}
        onComplete={(right) => {
          setProg((p) => ({ ...p, right, card: 0 }));
          setStage("cards");
        }}
        renderPrompt={(q) => (
          <Paper style={styles.qCard} top={14 + LINE}>
            <Text style={styles.qText}>{q.q}</Text>
          </Paper>
        )}
        renderNote={(q, correct, picked) =>
          correct ? null : <QuizLecture key={`${quiz.key}-${q.q}`} api={api} q={q} picked={picked} colors={colors} cache={lectures} onSaved={saveLectures} />
        }
      />
    );
  }
  if (view === "run" && quiz && stage === "cards") {
    return (
      <FlashcardReview
        key={`cards-${quiz.key}`}
        quiz
        startIdx={prog.card}
        onIndex={onCardIndex}
        words={quiz.questions.map((q) => ({ word: q.card?.front || q.q, meaning: q.card?.back || q.options[q.answer] }))}
        colors={colors}
        reduceMotion={reduceMotion}
        onFinish={async () => setStage("done")}
      />
    );
  }
  if (view === "run" && quiz && stage === "done") {
    const score = prog.right;
    const total = quiz.questions.length;
    const ratio = total ? score / total : 0;
    return (
      <View style={styles.center}>
        <Text style={[styles.scoreBig, { color: A.quiz }]}>
          {score}
          <Text style={[styles.scoreOf, { color: colors.textMuted }]}>/{total}</Text>
        </Text>
        <Text style={[styles.h2, { color: colors.text, textAlign: "center" }]}>
          {ratio >= 0.8 ? "Thuộc bài rồi đấy!" : ratio >= 0.5 ? "Ổn rồi, giữ nhịp này nhé" : "Làm lại một lượt nữa cho chắc nhé"}
        </Text>
        <Text style={[styles.body, { color: colors.textMuted, textAlign: "center" }]}>Số câu đúng, đã tổng ôn xong</Text>
        <View style={styles.rowBtns}>
          <PrimaryBtn label="Làm lại đề" color={A.quizBg} fg={A.quizFg} onPress={replay} />
          <LineBtn label="Đề mới" color={A.quiz} onPress={() => setView("input")} />
        </View>
      </View>
    );
  }

  const ready = source === "file" ? !!file : content.trim().length >= 2;
  return (
    <ScrollView contentContainerStyle={styles.panelScroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      {unfinished && (
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => (tap(), setView("resume"))}
          accessibilityRole="button"
          accessibilityLabel={`Tiếp tục đề đang làm dở: ${quiz.title}`}
          style={[styles.resumeBanner, { borderColor: A.quiz, backgroundColor: tint(A.quiz, 12) }]}
        >
          <Ionicons name="play-circle-outline" size={20} color={A.quiz} />
          <Text style={[styles.resumeBannerText, { color: colors.text }]} numberOfLines={1}>
            Tiếp tục: {quiz.title}
          </Text>
          <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
        </TouchableOpacity>
      )}
      <Text style={[styles.h1, { color: colors.text }]}>Tạo trắc nghiệm từ nội dung</Text>
      <View style={styles.srcRow}>
        {[
          ["text", "create-outline", "Tự viết"],
          ["file", "document-attach-outline", "Thêm file"],
        ].map(([k, icon, label]) => {
          const on = source === k;
          return (
            <TouchableOpacity
              key={k}
              activeOpacity={0.85}
              onPress={() => {
                tap();
                setErr("");
                setSource(k);
                if (k === "file" && !file) pickFile();
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={label}
              style={[styles.srcTab, { borderColor: on ? A.quizBg : colors.border, backgroundColor: on ? A.quizBg : colors.card }]}
            >
              <Ionicons name={icon} size={18} color={on ? A.quizFg : colors.text} />
              <Text style={[styles.srcTabText, { color: on ? A.quizFg : colors.text }]}>{label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {source === "text" ? (
        <>
          <Paper style={styles.inputPaper} top={14 + LINE}>
            <TextInput
              value={content}
              onChangeText={setContent}
              placeholder="Ví dụ: Triết học về cây lúa"
              placeholderTextColor={PAPER_MUTED}
              multiline
              maxLength={20000}
              style={styles.input}
              accessibilityLabel="Chủ đề hoặc nội dung bài học"
            />
          </Paper>
          <Text style={[styles.label, { color: colors.text }]}>Số câu</Text>
          <View style={styles.countRow}>
            {QUIZ_COUNTS.map((n) => {
              const on = count === n;
              return (
                <TouchableOpacity
                  key={String(n)}
                  activeOpacity={0.8}
                  onPress={() => {
                    tap();
                    setCount(n);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={n ? `${n} câu` : "AI tự quyết số câu"}
                  style={[styles.countTile, { borderColor: on ? A.quizBg : colors.border, backgroundColor: on ? A.quizBg : colors.card }]}
                >
                  {n ? (
                    <Text style={[styles.countNum, { color: on ? A.quizFg : colors.text }]}>{n}</Text>
                  ) : (
                    <Ionicons name="sparkles" size={22} color={on ? A.quizFg : colors.text} style={styles.countIcon} />
                  )}
                  <Text style={[styles.countUnit, { color: on ? A.quizFg : colors.textMuted, opacity: on ? 0.8 : 1 }]}>
                    {n ? "câu" : "AI quyết"}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </>
      ) : file ? (
        <View style={[styles.fileChip, styles.quizFile, { borderColor: colors.border, backgroundColor: colors.card }]}>
          <Ionicons name={fileIcon(file.name)} size={20} color={A.quiz} />
          <Text style={[styles.fileChipText, { color: colors.text }]} numberOfLines={2}>
            {file.name}
          </Text>
          <TouchableOpacity onPress={pickFile} hitSlop={8} accessibilityRole="button" accessibilityLabel="Đổi file">
            <Text style={[styles.fileChipAct, { color: A.quiz }]}>Đổi</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={pickFile}
          accessibilityRole="button"
          accessibilityLabel="Chọn file đề cương hoặc tài liệu"
          style={[styles.pickBox, { borderColor: A.quiz, backgroundColor: tint(A.quiz, 12) }]}
        >
          <Ionicons name="cloud-upload-outline" size={30} color={A.quiz} />
          <Text style={[styles.pickTitle, { color: colors.text }]}>Chọn file đề cương, tài liệu</Text>
          <Text style={[styles.small, { color: colors.textMuted, textAlign: "center" }]}>PDF, Word, Excel, ảnh chụp hoặc file chữ, tối đa 30MB</Text>
        </TouchableOpacity>
      )}

      {!!err && <Text style={[styles.err, { color: PEN_RED }]}>{err}</Text>}
      <PrimaryBtn label="Tạo trắc nghiệm" icon="sparkles" color={A.quizBg} fg={A.quizFg} disabled={!ready} onPress={create} />
    </ScrollView>
  );
}

/* ───────────────────────── Mặt thẻ của 2 nút chế độ ───────────────────────── */
// Từ vựng: một thẻ từ có khoen, nghiêng nhẹ, nằm trên một thẻ khác.
const VocabFace = ({ sample, color }) => (
  <View style={styles.faceArt} pointerEvents="none">
    <View style={[styles.faceCard, styles.faceCardBack]} />
    <View style={[styles.faceCard, { transform: [{ rotate: "-4deg" }] }]}>
      <View style={[styles.faceHole, { backgroundColor: color }]} />
      <Text style={styles.faceWord} numberOfLines={1} adjustsFontSizeToFit>
        {sample.word}
      </Text>
      <Text style={styles.faceSub} numberOfLines={1}>
        {sample.sub}
      </Text>
    </View>
    <View style={styles.faceRing} />
  </View>
);

// Trắc nghiệm: dải phiếu tô, mỗi câu một hàng ô tròn, đã tô một ô.
const QuizFace = ({ color }) => (
  <View style={styles.faceArt} pointerEvents="none">
    <View style={[styles.faceCard, styles.sheet, { transform: [{ rotate: "3deg" }] }]}>
      {[1, 0, 2].map((fill, row) => (
        <View key={row} style={styles.sheetRow}>
          <Text style={[styles.sheetNum, { color }]}>{row + 1}</Text>
          {LETTERS.map((l, c) => (
            <View key={l} style={[styles.sheetBubble, { borderColor: color }, c === fill && styles.sheetBubbleOn]}>
              <Text style={[styles.sheetBubbleText, { color: c === fill ? "#fff" : color }]}>{l}</Text>
            </View>
          ))}
        </View>
      ))}
    </View>
  </View>
);

/* ───────────────────────── Nút chế độ (thẻ ở giữa -> viên ngang ở đáy) ───────────────────────── */
const ModeButton = memo(function ModeButton({ k, morph, pulse, onPress, selected, caption, sample }) {
  const m = MODES[k];
  const A = useAccent();
  const color = A[`${k}Bg`];
  const fg = A[`${k}Fg`];
  const paperInk = A[`${k}Paper`];
  const cardOp = morph.interpolate({ inputRange: [0, 0.4], outputRange: [1, 0], extrapolate: "clamp" });
  const pillOp = morph.interpolate({ inputRange: [0.55, 1], outputRange: [0, 1], extrapolate: "clamp" });
  return (
    <Animated.View style={[styles.flex, styles.btnShadow, { transform: [{ scale: pulse }] }]}>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={selected ? `Đóng ${m.label}` : m.label}
        style={styles.flex}
      >
        {({ pressed }) => (
          <View style={[styles.modeBtn, { backgroundColor: color, transform: [{ scale: pressed ? 0.97 : 1 }] }]}>
            <Animated.View pointerEvents="none" style={[styles.modeCard, { opacity: cardOp }]}>
              {k === "vocab" ? <VocabFace sample={sample} color={color} /> : <QuizFace color={paperInk} />}
              <Text style={[styles.modeLabel, { color: fg }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                {m.label}
              </Text>
              <Text style={[styles.modeSub, { color: fg }]} numberOfLines={1}>
                {caption}
              </Text>
            </Animated.View>
            <Animated.View pointerEvents="none" style={[styles.modePill, { opacity: pillOp }]}>
              <View style={[styles.pillIcon, { backgroundColor: tint(fg, 0x33) }]}>
                <Ionicons name={m.icon} size={16} color={fg} />
              </View>
              <Text style={[styles.pillLabel, { color: fg }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                {m.label}
              </Text>
              {selected && <Ionicons name="close" size={18} color={fg} />}
            </Animated.View>
          </View>
        )}
      </Pressable>
    </Animated.View>
  );
});

/* ───────────────────────── Khung "Hôm nay đã học": thanh tô dạ quang ───────────────────────── */
// Nước = sóng, Task = sọc chéo; Học tập = mỗi ngôn ngữ một hàng ô (mỗi ô = một từ), nét bút dạ quang tô dần qua các ô,
// cây bút chạy theo mép nét tô và khẽ nhún như đang tô. Xong cả ngày -> đóng dấu như trên sổ thẻ từ.
const TRACK_H = 30;
const NIB_PATH = (() => {
  const steps = 4, sh = TRACK_H / steps;
  let d = `M 0 0 L ${NIB * 0.55} 0`;
  for (let i = 1; i <= steps; i++) d += ` L ${i % 2 ? NIB : NIB * 0.35} ${(i - 0.5) * sh} L ${NIB * 0.6} ${i * sh}`;
  return d + ` L 0 ${TRACK_H} Z`;
})();

const HiliteTrack = memo(function HiliteTrack({ flag, done, total, finished, loaded, reduceMotion, delay, colors, trackBg, divider }) {
  const A = useAccent();
  const [w, setW] = useState(0);
  const ratio = finished ? 1 : total ? Math.min(1, done / total) : 0;
  const prog = useRef(new Animated.Value(0)).current;
  const bob = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!loaded) return;
    if (reduceMotion) prog.setValue(ratio);
    else Animated.timing(prog, { toValue: ratio, duration: 1100, delay, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [ratio, loaded, reduceMotion, prog, delay]);

  const writing = loaded && !reduceMotion && !finished;
  useEffect(() => {
    if (!writing) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(bob, { toValue: 1, duration: 480, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(bob, { toValue: 0, duration: 480, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.delay(1000),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [writing, bob]);

  const span = w + NIB;
  const fillX = prog.interpolate({ inputRange: [0, 1], outputRange: [-span, 0] });
  const penX = prog.interpolate({ inputRange: [0, 1], outputRange: [-2, Math.max(0, w - 4)] });
  const cells = Math.min(total, 50);

  return (
    <View style={styles.trackRow}>
      <Text style={styles.trackFlag}>{flag}</Text>
      <View style={styles.flex} onLayout={(e) => setW(Math.round(e.nativeEvent.layout.width))}>
        <View style={[styles.track, { backgroundColor: trackBg }]}>
          {w > 0 && (
            <Animated.View pointerEvents="none" style={[styles.trackFill, { width: span, transform: [{ translateX: fillX }] }]}>
              <View style={[styles.flex, { backgroundColor: A.vocabBg }]} />
              <Svg width={NIB} height={TRACK_H}>
                <Path d={NIB_PATH} fill={A.vocabBg} />
              </Svg>
            </Animated.View>
          )}
          {cells > 1 &&
            Array.from({ length: cells - 1 }, (_, i) => (
              <View key={i} pointerEvents="none" style={[styles.trackTick, { left: `${((i + 1) / cells) * 100}%`, backgroundColor: divider }]} />
            ))}
        </View>
        {w > 0 && writing && (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.trackPen,
              {
                transform: [
                  { translateX: penX },
                  { translateY: bob.interpolate({ inputRange: [0, 1], outputRange: [0, -4] }) },
                  { rotate: bob.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "-10deg"] }) },
                ],
              },
            ]}
          >
            <Ionicons name="pencil" size={22} color={colors.text} />
          </Animated.View>
        )}
      </View>
      <Text style={[styles.trackCount, { color: finished ? colors.primary : colors.textMuted }]}>
        {finished && done <= total ? "Xong" : `${done}/${total}`}
      </Text>
    </View>
  );
});

const TodayProgress = memo(function TodayProgress({ langs, catalog, loaded, reduceMotion, onPress, note, colors, isDark, onLayout }) {
  const A = useAccent();
  const total = langs.reduce((s, l) => s + (l.today?.total || l.daily_count || 0), 0);
  const done = langs.reduce(
    (s, l) => s + Math.min(l.today?.done || 0, l.today?.total || l.daily_count || 0) + (l.today?.extra || 0),
    0,
  ); // gồm cả từ học thêm -> có thể vượt mục tiêu (20 / 10)
  const finished = langs.length > 0 && langs.every((l) => l.today?.finished);
  const ratio = finished ? 1 : total ? Math.min(1, done / total) : 0;

  const count = useRef(new Animated.Value(0)).current; // số % nhảy dần cùng nét tô
  const stamp = useRef(new Animated.Value(finished ? 1 : 0)).current;
  const press = useRef(new Animated.Value(1)).current;
  const [shownPct, setShownPct] = useState(0);
  const wasFinished = useRef(finished);

  useEffect(() => {
    const id = count.addListener(({ value }) => setShownPct(Math.round(value * 100)));
    return () => count.removeListener(id);
  }, [count]);
  useEffect(() => {
    if (!loaded) return;
    if (reduceMotion) count.setValue(ratio);
    else Animated.timing(count, { toValue: ratio, duration: 1100, delay: 180, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [ratio, loaded, reduceMotion, count]);
  useEffect(() => {
    if (finished && !wasFinished.current) {
      stamp.setValue(0);
      if (reduceMotion) stamp.setValue(1);
      else Animated.spring(stamp, { toValue: 1, friction: 5, tension: 140, useNativeDriver: true, delay: 1000 }).start();
    } else stamp.setValue(finished ? 1 : 0);
    wasFinished.current = finished;
  }, [finished, stamp, reduceMotion]);

  const sink = (v) => !reduceMotion && Animated.spring(press, { toValue: v, friction: 7, tension: 220, useNativeDriver: true }).start();
  const trackBg = mix(A.frame, A.vocabBg, isDark ? 0.22 : 0.14);
  const divider = mix(A.frame, A.vocabBg, isDark ? 0.08 : 0.04);

  return (
    <Animated.View onLayout={onLayout} style={[styles.btnShadow, { transform: [{ scale: press }] }]}>
      <Pressable
        onPress={onPress}
        onPressIn={() => sink(0.98)}
        onPressOut={() => sink(1)}
        accessibilityRole="button"
        accessibilityLabel={`Hôm nay đã học ${done} trên ${total} từ. ${note}. Chạm để học từ vựng`}
        style={[styles.progCard, { backgroundColor: A.frame, borderColor: colors.border }]}
      >
        <View style={[styles.frameEdge, { backgroundColor: A.vocabBg }]} />
        <View style={styles.progHead}>
          <View style={styles.flex}>
            <Text style={[styles.progTitle, { color: colors.textMuted }]}>Hôm nay đã học</Text>
            <Text numberOfLines={1}>
              <Text style={[styles.progNum, { color: colors.text }]}>{done}</Text>
              <Text style={[styles.progOf, { color: colors.textMuted }]}> / {total} từ</Text>
            </Text>
          </View>
          {finished ? (
            <Animated.View
              style={[
                styles.stamp,
                styles.progStamp,
                { opacity: stamp, transform: [{ rotate: "-12deg" }, { scale: stamp.interpolate({ inputRange: [0, 1], outputRange: [1.8, 1] }) }] },
              ]}
            >
              <Ionicons name="checkmark" size={16} color={PEN_RED} />
              <Text style={styles.stampText}>Xong{"\n"}hôm nay</Text>
            </Animated.View>
          ) : (
            <Text style={[styles.progPct, { color: colors.primary }]}>{shownPct}%</Text>
          )}
        </View>

        {langs.length > 0 && (
          <View style={styles.trackList}>
            {langs.map((l, i) => {
              const t = l.today?.total || l.daily_count || 0;
              return (
                <HiliteTrack
                  key={l.language}
                  flag={catalog[l.language]?.flag || "📘"}
                  done={Math.min(l.today?.done || 0, t) + (l.today?.extra || 0)}
                  total={t}
                  finished={!!l.today?.finished}
                  loaded={loaded}
                  reduceMotion={reduceMotion}
                  delay={180 + i * 160}
                  colors={colors}
                  trackBg={trackBg}
                  divider={divider}
                />
              );
            })}
          </View>
        )}

        {!!note && (
          <View style={styles.progFoot}>
            <Text style={[styles.progNote, { color: colors.textMuted }]} numberOfLines={2}>
              {note}
            </Text>
            <Ionicons name="arrow-forward" size={16} color={colors.textMuted} />
          </View>
        )}
      </Pressable>
    </Animated.View>
  );
});

/* ───────────────────────── TAB ───────────────────────── */
const StudyTab = memo(function StudyTab({ token, apiBase, authFetch, active = true, bottomPad = 110 }) {
  const { colors, accentKey, isDark } = useTheme();
  const owner = useMemo(() => String(decodeJWT(token || "")?.sub || ""), [token]); // đề trắc nghiệm lưu tạm theo tài khoản
  // Nền khung lấy từ bảng màu của chính theme (không tự pha từ màu chính -> lệch tông):
  //   sáng: card trắng pha 45% màu "pale" pastel của theme; tối: đúng màu card của theme (như thanh dock, các thẻ khác).
  // Giấy thẻ ngả theo màu NÚT của chế độ đang mở (Từ vựng / Trắc nghiệm, mỗi nút một màu, đổi theo theme):
  //   sáng pha 9% màu nút vào giấy trắng; tối pha 14% rồi dịu bớt về màu card cho đỡ chói. Dòng kẻ / rãnh tiến độ cùng tông.
  const accents = useMemo(() => {
    const base = studyAccents(accentKey, isDark, colors.primary);
    const paperOf = (btn) => {
      const paper = isDark ? mix(mix(PAPER, btn, 0.14), colors.card, 0.12) : mix(PAPER, btn, 0.09);
      return { paper, rule: mix(paper, btn, isDark ? 0.2 : 0.16) };
    };
    const common = {
      ...base,
      frame: isDark ? colors.card : mix(colors.card, colors.primaryPale || colors.primary, colors.primaryPale ? 0.45 : 0.15),
    };
    return { vocab: { ...common, ...paperOf(base.vocabBg) }, quiz: { ...common, ...paperOf(base.quizBg) } };
  }, [accentKey, isDark, colors.primary, colors.primaryPale, colors.card]);
  const api = useApi(token, apiBase, authFetch);
  const reduceMotion = useReduceMotion();
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [mode, setMode] = useState(null); // null | "vocab" | "quiz"
  const [shown, setShown] = useState(null); // chế độ đang vẽ trong khung (giữ lại lúc khung đang đóng)
  const [progH, setProgH] = useState(176); // chiều cao thật của khung "Hôm nay đã học" (đo lúc vẽ)
  const [langInfo, setLangInfo] = useState(null); // /api/study/languages: ghi chú dưới 2 thẻ + chữ mẫu trên thẻ từ

  // Mỗi nút: l/t/w/h/m chạy bằng JS (đổi được kích thước), pulse chạy native.
  const btn = useRef(
    Object.fromEntries(
      ORDER.map((k) => [
        k,
        {
          l: new Animated.Value(0),
          t: new Animated.Value(0),
          w: new Animated.Value(0),
          h: new Animated.Value(BTN_H),
          m: new Animated.Value(0),
          pulse: new Animated.Value(1),
        },
      ]),
    ),
  ).current;
  const frame = useRef(new Animated.Value(0)).current;
  const idle = useRef(new Animated.Value(1)).current; // ghi chú dưới 2 thẻ
  const intro = useRef(new Animated.Value(0)).current;

  const { w: W, h: H } = size;
  const bw = W ? (W - GAP * 3) / 2 : 0;
  // nhóm [khung tiến độ + 2 thẻ] canh giữa hơi lệch lên
  const progTop = H ? Math.max(6, H * 0.45 - (progH + GAP + BTN_H) / 2) : 0;
  const idleTop = progTop + progH + GAP;

  // Lấy tình hình ngôn ngữ khi mở tab (ở màn hình đầu), sang ngày mới và mỗi lần mở lại app
  const { day, tick } = useStudyDay();
  useEffect(() => {
    if (!active || mode || !token) return;
    api("/api/study/languages").then(setLangInfo).catch(() => {});
  }, [active, mode, token, api, day, tick]);

  const modeRef = useRef(mode);
  modeRef.current = mode;
  useEffect(() => {
    if (!active) return;
    if (modeRef.current || reduceMotion) {
      intro.setValue(1);
      return;
    }
    intro.setValue(0);
    Animated.spring(intro, { toValue: 1, friction: 7, tension: 60, useNativeDriver: true }).start();
  }, [active, intro, reduceMotion]);

  // Đích (vị trí + cỡ + dạng) của mỗi nút theo chế độ
  const target = useCallback(
    (k, m) => {
      if (!m) return { l: k === ORDER[0] ? GAP : GAP * 2 + bw, t: idleTop, w: bw, h: BTN_H, m: 0 };
      const avail = W - GAP * 2 - PILL_GAP;
      const dims = (x) => (x === m ? { w: avail * 0.6, h: PILL_H } : { w: avail * 0.4, h: PILL_H_SMALL });
      const first = dims(ORDER[0]);
      const me = dims(k);
      const l = k === ORDER[0] ? GAP : GAP + first.w + PILL_GAP;
      return { l, t: H - DOCK_H / 2 - me.h / 2 + DOCK_DROP, w: me.w, h: me.h, m: 1 };
    },
    [W, H, bw, idleTop],
  );

  useEffect(() => {
    if (!W) return;
    ORDER.forEach((k) => {
      const t = target(k, mode);
      ["l", "t", "w", "h", "m"].forEach((p) => btn[k][p].setValue(t[p]));
    });
  }, [W, H]); // eslint-disable-line react-hooks/exhaustive-deps

  // khung tiến độ đổi cao (thêm / bớt ngôn ngữ, dữ liệu về) -> 2 thẻ trượt theo
  useEffect(() => {
    if (!W || modeRef.current) return;
    ORDER.forEach((k) => {
      const t = target(k, null);
      if (reduceMotion) btn[k].t.setValue(t.t);
      else Animated.spring(btn[k].t, { toValue: t.t, friction: 9, tension: 60, useNativeDriver: false }).start();
    });
  }, [idleTop]); // eslint-disable-line react-hooks/exhaustive-deps

  const moveTo = (m) =>
    ORDER.flatMap((k) => {
      const t = target(k, m);
      return ["l", "t", "w", "h", "m"].map((p) =>
        reduceMotion
          ? Animated.timing(btn[k][p], { toValue: t[p], duration: 0, useNativeDriver: false })
          : Animated.spring(btn[k][p], { toValue: t[p], friction: 9, tension: 52, useNativeDriver: false }),
      );
    });

  const go = (next) => {
    if (!W) return;
    tap();
    const from = mode;
    const bump = (k) =>
      reduceMotion
        ? Animated.delay(0)
        : Animated.sequence([
            Animated.timing(btn[k].pulse, { toValue: 1.06, duration: 150, easing: Easing.out(Easing.quad), useNativeDriver: true }),
            Animated.spring(btn[k].pulse, { toValue: 1, friction: 5, tension: 120, useNativeDriver: true }),
          ]);
    const showFrame = Animated.spring(frame, { toValue: 1, friction: 8, tension: 60, useNativeDriver: true });
    if (!from && next) {
      // cùng lúc: thẻ được chọn nảy nhẹ, cả 2 thẻ trượt xuống đáy và biến thành viên ngang, khung hiện ra
      setShown(next);
      Animated.parallel([
        ...moveTo(next),
        bump(next),
        Animated.timing(idle, { toValue: 0, duration: 200, useNativeDriver: true }),
        Animated.sequence([Animated.delay(reduceMotion ? 0 : 120), showFrame]),
      ]).start();
    } else if (from && next) {
      Animated.parallel([
        ...moveTo(next),
        bump(next),
        Animated.sequence([Animated.timing(frame, { toValue: 0, duration: 150, useNativeDriver: true }), showFrame]),
      ]).start();
      setTimeout(() => modeRef.current === next && setShown(next), 150); // đã bấm sang chế độ khác thì bỏ
    } else {
      Keyboard.dismiss();
      Animated.parallel([
        Animated.timing(frame, { toValue: 0, duration: 180, useNativeDriver: true }),
        ...moveTo(null),
        Animated.timing(idle, { toValue: 1, duration: 300, delay: 200, useNativeDriver: true }),
      // Chỉ gỡ khung khi hoạt ảnh đóng chạy XONG và vẫn đang ở màn hình đầu. Trước đây bấm mở lại khi khung đang đóng
      // -> hoạt ảnh đóng bị ngắt nhưng vẫn gọi setShown(null) -> khung vừa mở biến mất.
      ]).start(({ finished }) => finished && !modeRef.current && setShown(null));
    }
    modeRef.current = next;
    setMode(next);
  };

  // Chữ trên 2 thẻ + ghi chú trong khung tiến độ, theo dữ liệu thật
  const langs = langInfo?.languages || [];
  const catalog = langInfo?.catalog || {};
  const firstLang = langs[0] && catalog[langs[0].language];
  const sample = firstLang ? { word: firstLang.native, sub: firstLang.name } : { word: "Từ vựng", sub: "Mỗi ngày vài từ mới" };
  const vocabCaption = langs.length
    ? langs.map((l) => catalog[l.language]?.name).filter(Boolean).join(" và ")
    : "Chọn ngôn ngữ để bắt đầu";
  const dueTotal = langs.reduce((s, l) => s + (l.due || 0), 0);
  const wordsLeft = langs.reduce((s, l) => s + (l.today?.finished ? 0 : (l.today?.total || l.daily_count) - (l.today?.done || 0)), 0);
  const idleNote = !langInfo
    ? ""
    : !langs.length
      ? "Bạn chưa thêm ngôn ngữ nào. Chạm Học từ vựng để chọn."
      : wordsLeft > 0
        ? `Hôm nay còn ${wordsLeft} từ mới chờ bạn${dueTotal > 0 ? `, ${dueTotal} từ đến hạn ôn` : ""}.`
        : langs.some((l) => !l.today?.finished)
          ? "Còn bước lật thẻ tổng kết để xong từ vựng hôm nay."
        : dueTotal > 0
          ? `Xong từ mới hôm nay. Có ${dueTotal} từ đến hạn ôn.`
          : `Xong từ vựng hôm nay, đã thuộc ${langs.reduce((s, l) => s + (l.learned || 0), 0)} từ.`;

  const frameStyle = {
    opacity: frame,
    transform: [{ translateY: frame.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) }],
  };
  const onLanguages = useCallback((d) => setLangInfo(d), []);

  return (
    <Accent.Provider value={accents.vocab}>
    <View style={[styles.flex, { paddingBottom: bottomPad }]}>
      <View style={styles.header}>
        <Text style={[styles.headerTitle, { color: colors.text }]}>Học tập</Text>
        <Text style={[styles.headerSub, { color: colors.textMuted }]}>{mode ? MODES[mode].label : "Chọn cách học hôm nay"}</Text>
      </View>
      <View
        style={styles.flex}
        onLayout={(e) => {
          const { width, height } = e.nativeEvent.layout;
          if (Math.round(width) !== W || Math.round(height) !== H) setSize({ w: Math.round(width), h: Math.round(height) });
        }}
      >
        {W > 0 && (
          <>
            <Animated.View
              pointerEvents={mode ? "none" : "box-none"}
              style={[
                styles.progWrap,
                {
                  top: progTop,
                  opacity: Animated.multiply(idle, intro),
                  transform: [{ translateY: Animated.add(intro.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }), idle.interpolate({ inputRange: [0, 1], outputRange: [-24, 0] })) }],
                },
              ]}
            >
              <TodayProgress
                langs={langs}
                catalog={catalog}
                loaded={!!langInfo}
                reduceMotion={reduceMotion}
                note={idleNote || "Đang mở sổ từ..."}
                colors={colors}
                isDark={isDark}
                onPress={() => go("vocab")}
                onLayout={(e) => {
                  const h = Math.round(e.nativeEvent.layout.height);
                  if (h && h !== progH) setProgH(h);
                }}
              />
            </Animated.View>

            {ORDER.map((k) => (
              // lớp ngoài (native): hiện ra khi mở tab; lớp trong (JS): vị trí + kích thước để biến hình
              <Animated.View
                key={k}
                pointerEvents="box-none"
                style={[
                  StyleSheet.absoluteFill,
                  {
                    zIndex: mode === k ? 3 : 2,
                    opacity: intro,
                    transform: [{ translateY: intro.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) }],
                  },
                ]}
              >
                <Animated.View style={{ position: "absolute", left: btn[k].l, top: btn[k].t, width: btn[k].w, height: btn[k].h }}>
                  <ModeButton
                    k={k}
                    morph={btn[k].m}
                    pulse={btn[k].pulse}
                    selected={mode === k}
                    sample={sample}
                    caption={k === "vocab" ? vocabCaption : "Từ chủ đề hoặc bài bạn dán vào"}
                    onPress={() => go(mode === k ? null : k)}
                  />
                </Animated.View>
              </Animated.View>
            ))}

            {shown && (
              <Animated.View
                pointerEvents={mode ? "auto" : "none"}
                style={[styles.frame, { bottom: DOCK_H + 4 - DOCK_DROP, backgroundColor: accents.vocab.frame, borderColor: colors.border }, frameStyle]}
              >
                <View style={[styles.frameEdge, { backgroundColor: accents.vocab[`${shown}Bg`] }]} />
                <Accent.Provider value={accents[shown] || accents.vocab}>
                  {shown === "vocab" ? (
                    <VocabPanel api={api} colors={colors} onLanguages={onLanguages} initialData={langInfo} cacheKey={token} day={day} tick={tick} />
                  ) : (
                    <QuizPanel api={api} colors={colors} owner={owner} />
                  )}
                </Accent.Provider>
              </Animated.View>
            )}
          </>
        )}
      </View>
    </View>
    </Accent.Provider>
  );
});

export default StudyTab;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  sourceCard: { flexDirection: "row", alignItems: "flex-start", gap: 12, borderWidth: 1.5, borderRadius: 16, padding: 14 },
  sourceIcon: { width: 42, height: 42, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  sourceTitle: { fontSize: 16.5, fontWeight: "800" },
  sourceDesc: { fontSize: 13.5, lineHeight: 19, marginTop: 3 },
  fileChip: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, marginTop: 10 },
  fileChipText: { flex: 1, fontSize: 13.5, fontWeight: "600" },
  fileChipAct: { fontSize: 13.5, fontWeight: "800" },
  countInputRow: { flexDirection: "row", alignItems: "center", borderWidth: 1.5, borderRadius: 16, marginTop: 16, paddingHorizontal: 8, paddingVertical: 6 },
  countStep: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  countInputMid: { flex: 1, alignItems: "center" },
  countInput: { fontSize: 34, fontWeight: "800", textAlign: "center", minWidth: 80, paddingVertical: 2 },
  countInputUnit: { fontSize: 13, marginTop: -2 },
  statusRow: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 12 },
  deckSource: { fontSize: 12.5, color: PAPER_MUTED, marginTop: 3 },
  header: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 6 },
  headerTitle: { fontSize: 30, fontWeight: "800", letterSpacing: -0.4 },
  headerSub: { fontSize: 15, marginTop: 2 },
  progWrap: { position: "absolute", left: GAP, right: GAP },
  progCard: { borderRadius: 24, borderWidth: 1, overflow: "hidden", paddingHorizontal: 20, paddingTop: 18, paddingBottom: 16 },
  progHead: { flexDirection: "row", alignItems: "center", minHeight: 78 },
  progTitle: { fontSize: 14, fontWeight: "700", letterSpacing: 0.2 },
  progNum: { fontSize: 46, fontWeight: "900", letterSpacing: -1.5 },
  progOf: { fontSize: 18, fontWeight: "700" },
  progPct: { fontSize: 36, fontWeight: "900", letterSpacing: -1.2, marginLeft: 8 },
  progStamp: { position: "relative", top: 0, right: 0, width: 74, height: 74, borderRadius: 37 },
  trackList: { gap: 12, marginTop: 10 },
  trackRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  trackFlag: { fontSize: 20, width: 26, textAlign: "center" },
  track: { height: TRACK_H, borderRadius: 10, overflow: "hidden" },
  trackFill: { position: "absolute", top: 0, left: 0, bottom: 0, flexDirection: "row" },
  trackTick: { position: "absolute", top: 7, bottom: 7, width: 1.5, marginLeft: -0.75, borderRadius: 1 },
  trackPen: { position: "absolute", left: 0, top: -12 },
  trackCount: { fontSize: 15, fontWeight: "800", minWidth: 44, textAlign: "right" },
  progFoot: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 14 },
  progNote: { flex: 1, fontSize: 13.5, lineHeight: 19, fontWeight: "500" },

  /* nút chế độ */
  btnShadow: { shadowColor: "#000", shadowOpacity: 0.12, shadowRadius: 8, shadowOffset: { width: 0, height: 4 }, borderRadius: 24 },
  modeBtn: { flex: 1, borderRadius: 24, overflow: "hidden" },
  modeCard: { position: "absolute", left: 0, top: 0, right: 0, bottom: 0, padding: 14, justifyContent: "flex-end" },
  modeLabel: { fontSize: 19, fontWeight: "800", letterSpacing: -0.2 },
  modeSub: { opacity: 0.8, fontSize: 12.5, marginTop: 2, fontWeight: "600" },
  modePill: {
    position: "absolute",
    left: 0,
    top: 0,
    right: 0,
    bottom: 0,
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: 8,
    paddingRight: 14,
  },
  pillIcon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 10,
  },
  pillLabel: { flex: 1, fontSize: 15, fontWeight: "800" },

  /* minh hoạ trên mặt thẻ */
  faceArt: { position: "absolute", left: 14, right: 14, top: 18, height: 112 },
  faceCard: {
    position: "absolute",
    left: 6,
    right: 6,
    top: 8,
    bottom: 0,
    backgroundColor: PAPER,
    borderRadius: 10,
    paddingLeft: 16,
    paddingRight: 10,
    justifyContent: "center",
  },
  faceCardBack: { backgroundColor: PAPER, opacity: 0.55, transform: [{ rotate: "5deg" }, { translateX: 6 }] },
  faceHole: { position: "absolute", left: 10, top: 10, width: 10, height: 10, borderRadius: 5 },
  faceRing: {
    position: "absolute",
    left: 12,
    top: -2,
    width: 16,
    height: 26,
    borderRadius: 8,
    borderWidth: 3,
    borderColor: RING,
  },
  faceWord: { fontFamily: SERIF, fontSize: 30, color: PAPER_INK, fontWeight: "700", marginTop: 8 },
  faceSub: { fontSize: 12, color: PAPER_MUTED, marginTop: 2 },
  sheet: { paddingLeft: 10, justifyContent: "space-evenly", paddingVertical: 8 },
  sheetRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  sheetNum: { width: 12, fontSize: 11, fontWeight: "800" },
  sheetBubble: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  sheetBubbleOn: { backgroundColor: PAPER_INK, borderColor: PAPER_INK },
  sheetBubbleText: { fontSize: 9.5, fontWeight: "800" },

  /* khung nội dung */
  frame: { position: "absolute", top: 4, left: GAP, right: GAP, borderRadius: 22, borderWidth: 1, overflow: "hidden" },
  frameEdge: { position: "absolute", left: 0, right: 0, top: 0, height: 4 },
  panelScroll: { padding: 20, paddingTop: 22, paddingBottom: 28 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 10 },

  h1: { fontSize: 23, fontWeight: "800", letterSpacing: -0.3, marginBottom: 6 },
  h2: { fontSize: 18, fontWeight: "700", lineHeight: 25 },
  body: { fontSize: 14.5, lineHeight: 21 },
  small: { fontSize: 13, lineHeight: 19, marginTop: 10 },
  label: { fontSize: 15, fontWeight: "700", marginTop: 20 },
  err: { fontSize: 14, marginTop: 12, fontWeight: "600" },

  backLink: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", marginBottom: 12, marginLeft: -4 },
  backLinkText: { fontSize: 14.5, fontWeight: "600" },
  stepBar: { flexDirection: "row", gap: 6 },
  stepSeg: { flex: 1, height: 4, borderRadius: 2 },
  stepCount: { fontSize: 13, fontWeight: "600", marginTop: 8, marginBottom: 4 },

  list: { marginTop: 14, gap: 8 },
  langGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 8, marginTop: 12 },
  langTile: { width: "31.8%", borderWidth: 1, borderRadius: 14, paddingVertical: 10, paddingHorizontal: 6, alignItems: "center" },
  langTileFlag: { fontSize: 26, lineHeight: 32 },
  langTileName: { fontSize: 13.5, fontWeight: "700", textAlign: "center", marginTop: 2 },
  langTileNative: { fontFamily: SERIF, fontSize: 12, marginTop: 1 },
  levelRow: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 12,
  },
  levelKey: { fontFamily: SERIF, fontSize: 19, fontWeight: "700", minWidth: 76 },
  levelDesc: { flex: 1, fontSize: 13.5, lineHeight: 19 },
  countRow: { flexDirection: "row", gap: 10, marginTop: 14 },
  countTile: { flex: 1, borderWidth: 1, borderRadius: 14, paddingVertical: 14, alignItems: "center" },
  countNum: { fontFamily: SERIF, fontSize: 26, fontWeight: "700" },
  countUnit: { fontSize: 12.5, marginTop: 1 },

  /* giấy */
  paperWrap: { position: "relative" },
  paper: { backgroundColor: PAPER, borderRadius: 14, overflow: "hidden" },
  rule: { position: "absolute", left: 0, right: 0, height: 1, backgroundColor: RULE },
  marginLine: { position: "absolute", top: 0, bottom: 0, left: 34, width: 1.5, backgroundColor: MARGIN },
  hole: { position: "absolute", left: 13, top: 14, width: 12, height: 12, borderRadius: 6 },
  ring: { position: "absolute", left: 14, top: -9, width: 10, height: 30, borderRadius: 5, borderWidth: 2.5, borderColor: RING },

  homeFixed: { flex: 1, padding: 20, paddingTop: 20, paddingBottom: 16 },
  deckStack: { flex: 1, gap: 14, marginTop: 16 },
  deck: { flex: 1 },
  deckBody: { flex: 1, paddingLeft: 50, paddingRight: 16, paddingTop: 16, paddingBottom: 16, justifyContent: "space-between" },
  deckTop: { flexDirection: "row", alignItems: "center", gap: 12 },
  deckFlag: { fontSize: 44, lineHeight: 52 },
  deckName: { fontFamily: SERIF, fontSize: 30, fontWeight: "700", color: PAPER_INK, letterSpacing: -0.3 },
  deckNative: { fontFamily: SERIF, fontSize: 16, color: PAPER_MUTED },
  deckSub: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 1 },
  levelChip: {
    fontSize: 12.5,
    fontWeight: "700",
    color: PAPER_MUTED,
    borderWidth: 1,
    borderColor: RULE,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 1,
    overflow: "hidden",
  },
  deckBig: { fontFamily: SERIF, color: PAPER_MUTED },
  deckBigNum: { fontSize: 44, fontWeight: "700", lineHeight: 50 },
  deckBigOf: { fontSize: 17 },
  deckTrack: { height: 16, borderRadius: 8, overflow: "hidden" },
  deckInk: { height: "100%", borderRadius: 8, overflow: "hidden" },
  deckShine: { position: "absolute", top: 0, bottom: 0, width: 40, backgroundColor: "rgba(255,255,255,0.45)" },
  deckFoot: { flexDirection: "row", alignItems: "center", marginTop: 12, gap: 10 },
  deckStatus: { flex: 1, fontSize: 15, fontWeight: "600", color: PAPER_INK },
  choiceRow: { flexDirection: "row", gap: 10, marginTop: 12 },
  choiceBtn: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 14, paddingVertical: 13, paddingHorizontal: 10 },
  choiceBtnLine: { borderWidth: 1.5, backgroundColor: "transparent" },
  choiceText: { fontSize: 15, fontWeight: "800" },
  moreBtn: { alignSelf: "stretch" },
  moreBack: { alignSelf: "stretch", marginTop: 10 },
  deckGo: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  reviewChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: PEN_RED,
  },
  reviewChipText: { fontSize: 13, fontWeight: "800", color: PEN_RED },
  stamp: {
    position: "absolute",
    right: 52,
    top: 14,
    width: 78,
    height: 78,
    borderRadius: 39,
    borderWidth: 2.5,
    borderColor: PEN_RED,
    alignItems: "center",
    justifyContent: "center",
    opacity: 0.9,
  },
  stampText: { fontSize: 12, lineHeight: 14, fontWeight: "900", color: PEN_RED, textAlign: "center" },
  addSlot: {
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderRadius: 14,
    paddingVertical: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  addText: { fontSize: 15, fontWeight: "700" },

  /* phiên luyện */
  playScroll: { padding: 18, paddingTop: 18, paddingBottom: 28 },
  playFixed: { flex: 1, paddingHorizontal: 18, paddingTop: 18, paddingBottom: 14 },
  gridFixed: { marginTop: 12, rowGap: 8 },
  tileCompact: { minHeight: 58, paddingVertical: 10, justifyContent: "center" },
  noteFixed: { marginTop: 12 },
  primaryBtnFixed: { marginTop: 10 },
  flashBodyDone: { minHeight: 0, paddingTop: 26, paddingBottom: 10 },
  headwordDone: { fontSize: 30 },
  playHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8, gap: 12 },
  playTitle: { flex: 1, fontSize: 13.5, fontWeight: "600" },
  stopText: { fontSize: 14, fontWeight: "700" },
  progressRow: { flexDirection: "row", gap: 3, marginBottom: 16 },
  progressSeg: { flex: 1, height: 4, borderRadius: 2 },
  flashcard: { marginTop: 6 },
  flashBody: { paddingLeft: 48, paddingRight: 18, paddingTop: 36, paddingBottom: 18, minHeight: 156, justifyContent: "center" },
  headword: { fontFamily: SERIF, fontSize: 40, fontWeight: "700", color: PAPER_INK },
  phonetic: { fontSize: 16, color: PAPER_MUTED, marginTop: 2 },
  phoneticToggle: {
    position: "absolute",
    top: 10,
    right: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: RULE,
    backgroundColor: PAPER,
  },

  phoneticToggleText: { fontSize: 12, fontWeight: "700" },
  ask: { fontSize: 13.5, color: PAPER_MUTED, marginTop: 14 },
  qCard: { marginTop: 4 },
  qText: {
    fontSize: 17,
    lineHeight: LINE,
    color: PAPER_INK,
    fontWeight: "600",
    paddingLeft: 48,
    paddingRight: 16,
    paddingTop: 14,
    paddingBottom: 14,
  },

  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", marginTop: 14, rowGap: 10 },
  tileWrap: { width: "48.6%" },
  tile: { minHeight: 82, borderRadius: 14, borderWidth: 1, padding: 12, gap: 8 },
  bubble: { width: 26, height: 26, borderRadius: 13, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  bubbleText: { fontSize: 12, fontWeight: "800" },
  tileText: { fontSize: 15, fontWeight: "600", lineHeight: 20 },
  tileTextPlain: { fontSize: 16, lineHeight: 22, paddingRight: 18 },
  tileMark: { position: "absolute", right: 10, top: 10 },
  strike: { textDecorationLine: "line-through", textDecorationColor: PEN_RED },

  note: { marginTop: 16, borderLeftWidth: 3, paddingLeft: 12, paddingVertical: 2 },
  noteTitle: { fontSize: 15, fontWeight: "800" },
  noteText: { fontSize: 14.5, lineHeight: 21, marginTop: 3 },
  noteWord: { fontFamily: SERIF, fontSize: 30, fontWeight: "700", marginTop: 6 },
  infoRow: { flexDirection: "row", alignItems: "baseline", gap: 10, marginTop: 6 },
  glyphList: { marginTop: 8, gap: 6 },
  glyphRow: { flexDirection: "row", gap: 12, alignItems: "flex-start", borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 6 },
  glyphChar: { fontSize: 34, lineHeight: 40, fontWeight: "600", minWidth: 40, textAlign: "center" },
  glyphLine: { fontSize: 13.5, lineHeight: 19 },
  glyphKey: { fontSize: 12, fontWeight: "700" },
  glyphHead: { marginTop: 2 },
  glyphHow: { marginTop: 2, fontWeight: "600" },
  infoLabel: { width: 70, fontSize: 13, fontWeight: "600" },
  infoValue: { flex: 1, fontSize: 15, lineHeight: 21, fontWeight: "600" },
  infoValueBig: { fontSize: 17, fontWeight: "800" },
  cardsWrap: { flex: 1, padding: 18, paddingBottom: 16 },
  cardFace: { ...StyleSheet.absoluteFillObject, backfaceVisibility: "hidden" },
  cardFront: { flex: 1, alignItems: "center", justifyContent: "center", paddingLeft: 44, paddingRight: 16 },
  cardWord: { fontFamily: SERIF, fontSize: 56, fontWeight: "700", color: PAPER_INK, textAlign: "center" },
  cardHint: { position: "absolute", bottom: 16, flexDirection: "row", alignItems: "center", gap: 6 },
  cardHintText: { fontSize: 13, color: PAPER_MUTED, fontWeight: "600" },
  cardBack: { flex: 1, paddingLeft: 50, paddingRight: 18, paddingTop: 26, paddingBottom: 16 },
  cardBackWord: { fontFamily: SERIF, fontSize: 34, fontWeight: "700", color: PAPER_INK },
  cardWordQuiz: { fontSize: 34, lineHeight: 42 },
  srcRow: { flexDirection: "row", gap: 10, marginTop: 14 },
  srcTab: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderWidth: 1.5, borderRadius: 14, paddingVertical: 13 },
  srcTabText: { fontSize: 15, fontWeight: "800" },
  pickBox: { marginTop: 16, borderWidth: 1.5, borderStyle: "dashed", borderRadius: 16, paddingVertical: 28, paddingHorizontal: 16, alignItems: "center", gap: 6 },
  pickTitle: { fontSize: 16, fontWeight: "800", marginTop: 4 },
  quizFile: { marginTop: 16, paddingVertical: 14 },
  countIcon: { marginVertical: 3 },
  resumeCard: { marginTop: 16, marginBottom: 16 },
  resumeMeta: { fontSize: 14, fontWeight: "600", marginTop: 8 },
  resumeBar: { height: 6, borderRadius: 3, marginTop: 12, overflow: "hidden" },
  resumeFill: { height: 6, borderRadius: 3 },
  resumeNew: { marginTop: 10, alignSelf: "stretch" },
  resumeBanner: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 11, marginBottom: 14 },
  resumeBannerText: { flex: 1, fontSize: 14, fontWeight: "700" },
  cardInfo: { marginTop: 8 },
  cardExample: { marginTop: 14, paddingTop: 10, borderTopWidth: 1 },
  cardExampleText: { fontFamily: SERIF, fontSize: 16, lineHeight: 23, color: PAPER_INK, fontStyle: "italic" },
  cardExampleRead: { fontSize: 14, lineHeight: 20, color: PAPER_MUTED, marginTop: 3, fontStyle: "italic" },
  cardExampleVi: { fontSize: 14.5, lineHeight: 21, color: PAPER_MUTED, marginTop: 3 },
  cardNav: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 4 },
  cardPrev: { width: 50, height: 50, borderRadius: 14, borderWidth: 1.5, alignItems: "center", justifyContent: "center", marginTop: 16 },
  cardNext: { flex: 1 },
  example: { marginTop: 10, borderTopWidth: 1, paddingTop: 8 },
  exampleText: { fontFamily: SERIF, fontSize: 15.5, lineHeight: 22, fontStyle: "italic" },
  exampleVi: { fontSize: 14, lineHeight: 20, marginTop: 2 },
  exampleRead: { fontSize: 13.5, lineHeight: 19, marginTop: 2 },
  streakNote: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12, marginTop: 6 },
  streakNoteText: { flex: 1, fontSize: 14, lineHeight: 20, fontWeight: "600" },

  scoreBig: { fontFamily: SERIF, fontSize: 56, fontWeight: "700" },
  scoreOf: { fontSize: 26 },

  primaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 14,
    paddingHorizontal: 20,
    borderRadius: 14,
    marginTop: 16,
  },
  primaryBtnText: { fontSize: 15.5, fontWeight: "800" },
  lineBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 13,
    paddingHorizontal: 18,
    borderRadius: 14,
    borderWidth: 1.5,
    marginTop: 16,
  },
  lineBtnText: { fontSize: 15, fontWeight: "800" },
  rowBtns: { flexDirection: "row", gap: 10, alignItems: "center" },

  inputPaper: { marginTop: 16 },
  input: {
    minHeight: LINE * 5 + 14,
    maxHeight: LINE * 9 + 14,
    paddingLeft: 48,
    paddingRight: 14,
    paddingTop: 18,
    paddingBottom: 10,
    fontSize: 15.5,
    lineHeight: LINE,
    color: PAPER_INK,
    textAlignVertical: "top",
  },
});
