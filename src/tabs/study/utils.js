// Hàm phụ dùng chung: ngày giờ VN, đáp án, phát âm, hàng đợi gửi lại khi mất mạng, chữ Hán
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Haptics from "expo-haptics";
import * as Speech from "expo-speech";
import { useCallback, useEffect, useState } from "react";
import { AccessibilityInfo, AppState } from "react-native";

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

const tap = () => Haptics.selectionAsync().catch(() => {});

// ── Phát âm (expo-speech, giọng đọc của máy) ──
const TTS_LANG = { en: "en-US", ja: "ja-JP", zh: "zh-CN", ko: "ko-KR", fr: "fr-FR", de: "de-DE", es: "es-ES", ru: "ru-RU", th: "th-TH" };
const speak = (text, lang, rate = 0.9) => {
  if (!text) return;
  Speech.stop().catch?.(() => {});
  Speech.speak(String(text), { language: TTS_LANG[lang] || lang, rate });
};
const stopSpeak = () => {
  Speech.stop().catch?.(() => {});
};

// Tuỳ chọn "tự đọc từ mới" (mặc định bật), nhớ trên máy; mọi nơi dùng hook cùng cập nhật khi bật / tắt
const AUTO_SPEAK_KEY = "study.autoSpeak.v1";
let autoSpeakOn = true;
let autoSpeakLoad = null;
const autoSpeakSubs = new Set();
const loadAutoSpeak = () =>
  (autoSpeakLoad ||= AsyncStorage.getItem(AUTO_SPEAK_KEY)
    .then((v) => {
      autoSpeakOn = v !== "0";
    })
    .catch(() => {}));
function useAutoSpeak() {
  const [on, setOn] = useState(autoSpeakOn);
  useEffect(() => {
    autoSpeakSubs.add(setOn);
    loadAutoSpeak().then(() => setOn(autoSpeakOn));
    return () => {
      autoSpeakSubs.delete(setOn);
    };
  }, []);
  const set = useCallback((v) => {
    autoSpeakOn = !!v;
    AsyncStorage.setItem(AUTO_SPEAK_KEY, v ? "1" : "0").catch(() => {});
    autoSpeakSubs.forEach((f) => f(autoSpeakOn));
    if (!v) stopSpeak(); // tắt là im ngay
  }, []);
  return [on, set];
}
const autoSpeakReady = () => loadAutoSpeak().then(() => autoSpeakOn); // đọc tuỳ chọn đã lưu trước khi tự đọc lần đầu

// ── Câu trả lời gửi lỗi vì mất mạng: lưu trên máy (theo tài khoản), có mạng thì gửi lại ──
const NET_ERR = /network|fetch|timed? ?out|abort/i;
const PENDING_TTL = 3 * 86400000; // quá 3 ngày thì bỏ
let pendingChain = Promise.resolve(); // mọi thao tác với hàng đợi chạy lần lượt (không ghi đè nhau)
const withPending = (owner, fn) => {
  const run = pendingChain.then(async () => {
    const k = `study.pending.v1.${owner || "anon"}`;
    let list = [];
    try {
      list = JSON.parse((await AsyncStorage.getItem(k)) || "[]");
    } catch {
      list = [];
    }
    const next = await fn(list);
    if (next !== list) await AsyncStorage.setItem(k, JSON.stringify(next)).catch(() => {});
    return next;
  });
  pendingChain = run.catch(() => {});
  return run;
};
function usePendingSync(api, owner) {
  // send: gửi ngay; lỗi mạng thì cất vào hàng đợi rồi vẫn báo lỗi cho nơi gọi
  const send = useCallback(
    async (path, body) => {
      try {
        return await api(path, { method: "POST", body: JSON.stringify(body) });
      } catch (e) {
        if (NET_ERR.test(String(e?.message))) await withPending(owner, (list) => [...list, { path, body, at: Date.now() }]);
        throw e;
      }
    },
    [api, owner],
  );
  // flush: gửi lại các câu đang chờ; trả số câu còn kẹt (vẫn mất mạng)
  const flush = useCallback(
    () =>
      withPending(owner, async (list) => {
        if (!list.length) return list;
        const left = [];
        for (const it of list) {
          if (Date.now() - it.at > PENDING_TTL) continue;
          try {
            await api(it.path, { method: "POST", body: JSON.stringify(it.body) });
          } catch (e) {
            if (NET_ERR.test(String(e?.message))) left.push(it); // lỗi khác (bộ của ngày đã xoá...) thì bỏ
          }
        }
        return left;
      }).then((l) => l.length),
    [api, owner],
  );
  return { send, flush };
}

function useReduceMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled?.().then(setReduce).catch(() => {});
    const sub = AccessibilityInfo.addEventListener?.("reduceMotionChanged", setReduce);
    return () => sub?.remove?.();
  }, []);
  return reduce;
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

/* ───────────────────────── Một ngôn ngữ đang học: thẻ to, chạm cả thẻ để học bộ từ hôm nay ───────────────────────── */
// Tiến độ hôm nay = một vệt bút dạ quang kéo dọc dòng kẻ. Học xong thì một con dấu mực đỏ "đóng" xuống góc thẻ.
// celebrate: vừa học xong trong phiên trước -> thẻ mới vẽ lại vẫn cho dấu "đóng" xuống một lần.
// "HSK 3" đã có tên thang -> không ghép thêm "HSK"; "B1" -> "CEFR B1"
const levelText = (cat, key) => {
  const label = cat.levels.find((l) => l.key === key)?.label || key;
  return label.toUpperCase().startsWith(cat.scale.toUpperCase()) ? label : `${cat.scale} ${label}`;
};

export { fixAnswer, fmtOrigin, GLYPH_LANGS, glyphsOf, levelText, localDay, meaningHint, NET_ERR, originLabel, autoSpeakReady, speak, stopSpeak, tap, useAutoSpeak, usePendingSync, useReduceMotion, useStudyDay };
