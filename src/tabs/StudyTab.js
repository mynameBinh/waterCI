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
import AsyncStorage from "@react-native-async-storage/async-storage";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, Keyboard, StyleSheet, Text, View } from "react-native";
import { useTheme } from "../context/ThemeContext";
import { useApi } from "../hooks/useApi";
import { decodeJWT } from "../utils/jwt";

import { QuizPanel } from "./study/QuizPanel";
import { ModeButton, TodayProgress } from "./study/StudyHome";
import { styles } from "./study/styles";
import {
  Accent,
  BTN_H,
  DOCK_DROP,
  DOCK_H,
  GAP,
  mix,
  MODES,
  ORDER,
  PAPER,
  PILL_GAP,
  PILL_H,
  PILL_H_SMALL,
  studyAccents,
} from "./study/theme";
import { tap, useReduceMotion, useStudyDay } from "./study/utils";
import { VocabPanel } from "./study/VocabPanel";

// Dữ liệu ngôn ngữ lần trước (RAM + máy): khung "Hôm nay đã học" có ngay đúng chiều cao lúc mở tab,
// nên 2 thẻ bên dưới không bị đẩy xuống khi dữ liệu mới về (nguyên nhân 2 nút "giật" lúc mới mở app).
const LANG_CACHE_KEY = (owner) => `study_langs:${owner}`;
const langMemCache = new Map();
// Chờ dữ liệu tối đa chừng này rồi vẫn hiện (mạng chậm / chưa có cache), tránh màn hình trống lâu
const REVEAL_WAIT_MS = 700;
const SLIDE = { friction: 9, tension: 60 }; // cùng một lò xo cho khung tiến độ và 2 thẻ -> di chuyển khớp nhau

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
  const [langInfo, setLangInfoState] = useState(() => langMemCache.get(owner) || null); // /api/study/languages
  const setLangInfo = useCallback(
    (d) => {
      setLangInfoState(d);
      if (!d || !owner) return;
      langMemCache.set(owner, d);
      AsyncStorage.setItem(LANG_CACHE_KEY(owner), JSON.stringify(d)).catch(() => {});
    },
    [owner],
  );
  // Mở app lần đầu: lấy bản đã lưu trên máy (nhanh hơn mạng nhiều) để dựng đúng bố cục ngay
  useEffect(() => {
    if (!owner || langMemCache.has(owner)) return undefined;
    let live = true;
    AsyncStorage.getItem(LANG_CACHE_KEY(owner))
      .then((raw) => {
        if (!live || !raw) return;
        const d = JSON.parse(raw);
        langMemCache.set(owner, d);
        setLangInfoState((cur) => cur || d);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [owner]);
  const [progMeasured, setProgMeasured] = useState(false); // đã đo chiều cao thật của khung tiến độ
  const [waitedEnough, setWaitedEnough] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setWaitedEnough(true), REVEAL_WAIT_MS);
    return () => clearTimeout(t);
  }, []);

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
  const progTopAnim = useRef(new Animated.Value(0)).current; // vị trí khung tiến độ, trượt cùng lò xo với 2 thẻ
  const revealedRef = useRef(false); // đã hiện xong lần đầu: trước đó mọi thay đổi bố cục đặt thẳng, không trượt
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
  // Chỉ chạy hiệu ứng hiện ra khi bố cục đã ỔN ĐỊNH: đã đo khung tiến độ và đã có dữ liệu ngôn ngữ (hoặc chờ đủ lâu).
  // Trước đây hiệu ứng chạy ngay, rồi dữ liệu về làm khung cao lên -> 2 thẻ bị đẩy xuống giữa chừng.
  const layoutReady = W > 0 && progMeasured && (!!langInfo || waitedEnough);
  useEffect(() => {
    if (!active) return undefined;
    if (modeRef.current || reduceMotion) {
      intro.setValue(1);
      revealedRef.current = true;
      return undefined;
    }
    intro.setValue(0);
    if (!layoutReady) return undefined;
    revealedRef.current = false;
    const anim = Animated.spring(intro, { toValue: 1, friction: 8, tension: 70, useNativeDriver: true });
    anim.start(({ finished }) => {
      if (finished) revealedRef.current = true;
    });
    return () => anim.stop();
  }, [active, intro, reduceMotion, layoutReady]);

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
    progTopAnim.setValue(progTop);
    ORDER.forEach((k) => {
      const t = target(k, mode);
      ["l", "t", "w", "h", "m"].forEach((p) => btn[k][p].setValue(t[p]));
    });
  }, [W, H]); // eslint-disable-line react-hooks/exhaustive-deps

  // Khung tiến độ đổi cao (thêm / bớt ngôn ngữ, dữ liệu về):
  //  - chưa hiện xong lần đầu / tab đang ẩn / giảm chuyển động -> đặt thẳng vị trí (người dùng không thấy cảnh xê dịch);
  //  - đang hiện -> khung và 2 thẻ trượt CÙNG một lò xo nên đi khớp nhau (trước đây khung nhảy, thẻ trượt -> lệch).
  useEffect(() => {
    if (!W) return;
    const instant = reduceMotion || !revealedRef.current || !active;
    if (instant) progTopAnim.setValue(progTop);
    else Animated.spring(progTopAnim, { toValue: progTop, ...SLIDE, useNativeDriver: false }).start();
    if (modeRef.current) return;
    ORDER.forEach((k) => {
      const t = target(k, null);
      if (instant) btn[k].t.setValue(t.t);
      else Animated.spring(btn[k].t, { toValue: t.t, ...SLIDE, useNativeDriver: false }).start();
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
            {/* lớp ngoài (JS): vị trí top; lớp trong (native): hiện ra / ẩn đi — không trộn hai driver trên một View */}
            <Animated.View pointerEvents={mode ? "none" : "box-none"} style={[styles.progWrap, { top: progTopAnim }]}>
            <Animated.View
              pointerEvents="box-none"
              style={{
                opacity: Animated.multiply(idle, intro),
                transform: [{ translateY: Animated.add(intro.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }), idle.interpolate({ inputRange: [0, 1], outputRange: [-24, 0] })) }],
              }}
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
                  if (h && !progMeasured) setProgMeasured(true);
                }}
              />
            </Animated.View>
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
                    <VocabPanel api={api} colors={colors} onLanguages={onLanguages} initialData={langInfo} cacheKey={token} owner={owner} day={day} tick={tick} />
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
