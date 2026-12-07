// Tab "Học tập": học từ vựng hằng ngày + tạo trắc nghiệm bằng AI (backend: integrations/study.py).
//
// Ngôn ngữ thiết kế: đồ dùng học tập của học sinh.
//  - Từ vựng = sổ thẻ từ có khoen (単語帳): thẻ giấy kẻ dòng, lề đỏ, từ chính in chữ có chân như mục từ trong từ điển, mực xanh bút bi.
//  - Trắc nghiệm = phiếu tô trắc nghiệm: ô tròn A B C D, mực đỏ hồng như phiếu thi.
//  - Đáp án đúng được "tô dạ quang", đáp án sai bị gạch bằng bút đỏ.
//  Chuyển động chính duy nhất: bấm chọn chế độ -> thẻ to ở giữa biến thành viên ngang ở đáy, nhường chỗ cho khung nội dung.
//
// Từ vựng: tối đa 2 ngôn ngữ. Thêm ngôn ngữ qua 3 bước: ngôn ngữ -> trình độ theo chuẩn của tiếng đó (CEFR, JLPT, HSK, TOPIK...)
// -> số từ mỗi lần (mặc định 10). Đúng -> lưu, không ra lại, 3 ngày sau vào Ôn tập (tối đa 10 từ). Sai -> làm lại cuối phiên.
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Alert,
  Animated,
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

import { parseQuizBody } from "../components/fileTools/exportMeta";
import { useTheme } from "../context/ThemeContext";
import { useApi } from "../hooks/useApi";

/* ───────────────────────── Token ───────────────────────── */
const INK = "#2B57C9"; // mực bút bi xanh: Từ vựng
const SHEET = "#C93A62"; // mực đỏ hồng của phiếu tô trắc nghiệm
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
  vocab: { label: "Học từ vựng", icon: "albums-outline", color: INK },
  quiz: { label: "Tạo trắc nghiệm", icon: "checkbox-outline", color: SHEET },
};
const ORDER = ["vocab", "quiz"];
const GAP = 16;
const BTN_H = 210;
const PILL_H = 54;
const PILL_H_SMALL = 44;
const PILL_GAP = 10;
const DOCK_H = PILL_H + 18;

const tint = (hex, a) => hex + Math.round(a).toString(16).padStart(2, "0");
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
const Paper = memo(function Paper({ children, style, ring, margin = true, lines = true, top = LINE + 14, holeColor }) {
  const [h, setH] = useState(0);
  const count = lines && h ? Math.max(0, Math.floor((h - top) / LINE)) : 0;
  return (
    <View style={[styles.paperWrap, style]}>
      <View style={styles.paper} onLayout={(e) => setH(e.nativeEvent.layout.height)}>
        {Array.from({ length: count }, (_, i) => (
          <View key={i} pointerEvents="none" style={[styles.rule, { top: top + i * LINE }]} />
        ))}
        {margin && <View pointerEvents="none" style={styles.marginLine} />}
        {ring && <View pointerEvents="none" style={[styles.hole, { backgroundColor: holeColor }]} />}
        {children}
      </View>
      {ring && <View pointerEvents="none" style={styles.ring} />}
    </View>
  );
});

/* ───────────────────────── Nút bấm ───────────────────────── */
const PrimaryBtn = ({ label, icon, color, onPress, disabled, loading, style }) => (
  <TouchableOpacity
    activeOpacity={0.85}
    disabled={disabled || loading}
    onPress={onPress}
    accessibilityRole="button"
    accessibilityLabel={label}
    accessibilityState={{ disabled: !!(disabled || loading) }}
    style={[styles.primaryBtn, { backgroundColor: color, opacity: disabled ? 0.4 : 1 }, style]}
  >
    {loading ? <ActivityIndicator color="#fff" /> : icon ? <Ionicons name={icon} size={17} color="#fff" /> : null}
    <Text style={styles.primaryBtnText}>{label}</Text>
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
const AnswerTile = memo(function AnswerTile({ i, text, state, dim, disabled, onPress, colors, accent }) {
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
        accessibilityLabel={`Đáp án ${LETTERS[i]}: ${text}`}
        accessibilityState={{ disabled: !!disabled, selected: right || wrong }}
        style={[
          styles.tile,
          {
            backgroundColor: right ? HILITE : colors.card,
            borderColor: right ? HILITE : wrong ? PEN_RED : colors.border,
          },
        ]}
      >
        <View style={[styles.bubble, { borderColor: bubbleLine, backgroundColor: bubbleFill }]}>
          <Text style={[styles.bubbleText, { color: right || wrong ? "#fff" : accent }]}>{LETTERS[i]}</Text>
        </View>
        <Text
          style={[styles.tileText, { color: right ? PAPER_INK : wrong ? PEN_RED : colors.text }, wrong && styles.strike]}
          numberOfLines={4}
        >
          {text}
        </Text>
      </Pressable>
    </Animated.View>
  );
});

/* ───────────────────────── Một phiên luyện (dùng chung cho từ vựng + trắc nghiệm) ───────────────────────── */
// Hết lượt mà còn câu sai thì làm lại các câu sai tới khi đúng hết.
// onAnswer(item, correct, round): round 0 = lượt đầu. renderPrompt(item) vẽ phần đề. renderNote(item, correct) -> chữ dưới đáp án.
function PracticeRunner({ items, title, renderPrompt, renderNote, onAnswer, onExit, colors, accent, doneActions, autoNextOnRight }) {
  const [queue, setQueue] = useState(items);
  const [idx, setIdx] = useState(0);
  const [picked, setPicked] = useState(null);
  const [round, setRound] = useState(0);
  const [phase, setPhase] = useState("play"); // play | retry | done
  const wrongs = useRef([]);
  const firstRight = useRef(0);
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
    setPicked(null);
    if (idx + 1 < queue.length) setIdx(idx + 1);
    else setPhase(wrongs.current.length ? "retry" : "done");
    slideIn();
  }, [idx, queue.length, slideIn]);

  const pick = (k) => {
    if (picked !== null || !item) return;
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
    setQueue(wrongs.current);
    wrongs.current = [];
    setIdx(0);
    setRound((r) => r + 1);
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
        <PrimaryBtn label="Làm lại câu sai" icon="refresh" color={accent} onPress={startRetry} />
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
        {doneActions}
      </Animated.View>
    );
  }
  if (!item) return null;
  const answered = picked !== null;
  const correct = answered && picked === item.answer;
  return (
    <ScrollView contentContainerStyle={styles.playScroll} showsVerticalScrollIndicator={false}>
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
      <Animated.View style={animStyle}>
        {renderPrompt(item)}
        <View style={styles.grid}>
          {item.options.slice(0, 4).map((o, k) => {
            let state = "idle";
            if (answered && k === item.answer) state = "right";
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
              />
            );
          })}
        </View>
        {answered && (
          <View style={[styles.note, { borderLeftColor: correct ? colors.text : PEN_RED }]}>
            <Text style={[styles.noteTitle, { color: correct ? colors.text : PEN_RED }]}>
              {correct ? "Đúng rồi" : `Chưa đúng, đáp án là ${LETTERS[item.answer]}`}
            </Text>
            {renderNote?.(item, correct)}
          </View>
        )}
        {answered && !(correct && autoNextOnRight) && (
          <PrimaryBtn label={idx + 1 < queue.length ? "Câu tiếp" : "Xong lượt này"} color={accent} onPress={next} />
        )}
      </Animated.View>
    </ScrollView>
  );
}

/* ───────────────────────── Thêm / sửa ngôn ngữ: 3 bước ───────────────────────── */
const STEP_TITLES = ["Bạn muốn học tiếng gì?", "Chọn trình độ", "Mỗi lần học bao nhiêu từ?"];

function SetupWizard({ catalog, counts, defaultCount, taken, initial, onCancel, onSave, colors }) {
  const editing = !!initial?.language;
  const firstStep = editing ? 1 : 0;
  const [step, setStep] = useState(firstStep);
  const [language, setLanguage] = useState(initial?.language || null);
  const [level, setLevel] = useState(initial?.level || null);
  const [count, setCount] = useState(initial?.daily_count || defaultCount);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const anim = useRef(new Animated.Value(1)).current;
  const lang = language ? catalog[language] : null;

  const goStep = (s) => {
    tap();
    anim.setValue(0);
    setStep(s);
    Animated.timing(anim, { toValue: 1, duration: 240, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  };
  const save = async () => {
    setSaving(true);
    setErr("");
    try {
      await onSave({ language, level, daily_count: count });
    } catch (e) {
      setErr(e.message);
      setSaving(false);
    }
  };

  const back = step > firstStep ? () => goStep(step - 1) : onCancel;
  return (
    <ScrollView contentContainerStyle={styles.panelScroll} showsVerticalScrollIndicator={false}>
      {back && <BackLink label={step > firstStep ? "Bước trước" : "Huỷ"} onPress={back} colors={colors} />}
      <View style={styles.stepBar}>
        {[0, 1, 2].map((i) => (
          <View key={i} style={[styles.stepSeg, { backgroundColor: i <= step ? INK : colors.border }]} />
        ))}
      </View>
      <Text style={[styles.stepCount, { color: colors.textMuted }]}>Bước {step + 1} trên 3</Text>
      <Text style={[styles.h1, { color: colors.text }]}>
        {step === 1 && lang ? `Trình độ ${lang.name.toLowerCase()}` : STEP_TITLES[step]}
      </Text>

      <Animated.View
        style={{ opacity: anim, transform: [{ translateX: anim.interpolate({ inputRange: [0, 1], outputRange: [20, 0] }) }] }}
      >
        {step === 0 && (
          <View style={styles.list}>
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
                    styles.langRow,
                    { borderColor: on ? INK : colors.border, backgroundColor: on ? tint(INK, 18) : colors.card },
                    isTaken && { opacity: 0.45 },
                  ]}
                >
                  <Text style={styles.flag}>{c.flag}</Text>
                  <Text style={[styles.langName, { color: colors.text }]}>{c.name}</Text>
                  <Text style={[styles.langNative, { color: colors.textMuted }]} numberOfLines={1}>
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
              Theo thang {lang.scale}, từ dễ đến khó. AI sẽ ra từ đúng với trình độ bạn chọn.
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
                      { borderColor: on ? INK : colors.border, backgroundColor: on ? tint(INK, 18) : colors.card },
                    ]}
                  >
                    <Text style={[styles.levelKey, { color: on ? INK : colors.text }]}>{lv.label}</Text>
                    <Text style={[styles.levelDesc, { color: colors.textMuted }]}>{lv.desc}</Text>
                    {on && <Ionicons name="checkmark" size={18} color={INK} />}
                  </TouchableOpacity>
                );
              })}
            </View>
          </>
        )}

        {step === 2 && (
          <>
            <Text style={[styles.body, { color: colors.textMuted }]}>
              {lang?.flag} {lang?.name}, {lang?.levels.find((l) => l.key === level)?.label}. Bạn có thể đổi lại bất cứ lúc nào.
            </Text>
            <View style={styles.countRow}>
              {counts.map((n) => {
                const on = count === n;
                return (
                  <TouchableOpacity
                    key={n}
                    activeOpacity={0.8}
                    onPress={() => {
                      tap();
                      setCount(n);
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={`${n} từ mỗi lần`}
                    style={[styles.countTile, { borderColor: on ? INK : colors.border, backgroundColor: on ? INK : colors.card }]}
                  >
                    <Text style={[styles.countNum, { color: on ? "#fff" : colors.text }]}>{n}</Text>
                    <Text style={[styles.countUnit, { color: on ? "rgba(255,255,255,0.8)" : colors.textMuted }]}>từ</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            {count === defaultCount && (
              <Text style={[styles.small, { color: colors.textMuted }]}>{defaultCount} từ là mức mặc định, vừa sức mỗi ngày.</Text>
            )}
            {!!err && <Text style={[styles.err, { color: PEN_RED }]}>{err}</Text>}
            <PrimaryBtn
              label={editing ? "Lưu thay đổi" : "Lưu và bắt đầu"}
              icon="checkmark"
              color={INK}
              disabled={!language || !level}
              loading={saving}
              onPress={save}
            />
          </>
        )}
      </Animated.View>
    </ScrollView>
  );
}

/* ───────────────────────── Một ngôn ngữ đang học ───────────────────────── */
const LanguageDeck = memo(function LanguageDeck({ item, cat, onLearn, onReview, onMenu, colors }) {
  const lv = cat.levels.find((l) => l.key === item.level);
  return (
    <Paper ring holeColor={colors.card} style={styles.deck}>
      <View style={styles.deckBody}>
        <View style={styles.deckHead}>
          <Text style={styles.deckFlag}>{cat.flag}</Text>
          <View style={styles.flex}>
            <Text style={styles.deckName}>{cat.name}</Text>
            <Text style={styles.deckNative}>{cat.native}</Text>
          </View>
          <TouchableOpacity onPress={onMenu} hitSlop={12} accessibilityRole="button" accessibilityLabel={`Tuỳ chỉnh ${cat.name}`}>
            <Ionicons name="ellipsis-horizontal" size={20} color={PAPER_MUTED} />
          </TouchableOpacity>
        </View>
        <Text style={styles.deckLine}>
          {cat.scale} {lv?.label || item.level}, {item.daily_count} từ mỗi lần
        </Text>
        <Text style={styles.deckLine}>
          Đã thuộc {item.learned} từ
          {item.due > 0 ? <Text style={{ color: PEN_RED, fontWeight: "700" }}>, {item.due} từ đến hạn ôn</Text> : null}
        </Text>
        <View style={styles.deckBtns}>
          <PrimaryBtn label={`Học ${item.daily_count} từ`} color={INK} onPress={onLearn} style={styles.deckBtn} />
          {item.due > 0 && (
            <LineBtn label={`Ôn ${Math.min(10, item.due)} từ`} color={PEN_RED} onPress={onReview} style={styles.deckBtn} />
          )}
        </View>
      </View>
    </Paper>
  );
});

/* ───────────────────────── Khung TỪ VỰNG ───────────────────────── */
function VocabPanel({ api, colors, onLanguages }) {
  const [view, setView] = useState("loading"); // loading | error | home | setup | fetching | play
  const [data, setData] = useState(null);
  const [setup, setSetup] = useState(null); // { initial } | null
  const [session, setSession] = useState(null);
  const [err, setErr] = useState("");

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
    load();
  }, [load]);

  const start = async (lang, kind) => {
    tap();
    setErr("");
    setView("fetching");
    try {
      const d =
        kind === "review"
          ? await api(`/api/study/vocab/review?language=${encodeURIComponent(lang.language)}`)
          : await api("/api/study/vocab/session", { method: "POST", body: JSON.stringify({ language: lang.language }) });
      if (!d.words?.length) throw new Error(kind === "review" ? "Chưa có từ nào đến hạn ôn." : "AI chưa ra được từ, thử lại sau ít phút.");
      setSession({ kind, lang, words: d.words, key: Date.now() });
      setView("play");
    } catch (e) {
      setErr(e.message);
      setView("home");
    }
  };

  const onAnswer = useCallback(
    (w, correct, round) => {
      if (!session) return;
      if (session.kind === "learn") {
        if (!correct) return; // sai -> chỉ ghi nhớ trong phiên để làm lại
        api("/api/study/vocab/learned", {
          method: "POST",
          body: JSON.stringify({
            language: session.lang.language,
            word: w.word,
            meaning: w.meaning,
            phonetic: w.phonetic || null,
            example: w.example || null,
            options: w.options,
            answer: w.answer,
          }),
        }).catch(() => {});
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

  const saveLanguage = async ({ language, level, daily_count }) => {
    const isNew = !setup?.initial;
    await api(`/api/study/languages/${language}`, { method: "PUT", body: JSON.stringify({ level, daily_count }) });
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
        text: "Đổi trình độ hoặc số từ",
        onPress: () => {
          setSetup({ initial: item });
          setView("setup");
        },
      },
      {
        text: "Bỏ ngôn ngữ này",
        style: "destructive",
        onPress: () =>
          Alert.alert(`Bỏ ${c.name.toLowerCase()}?`, "Các từ đã thuộc vẫn được giữ, thêm lại là thấy.", [
            { text: "Giữ lại", style: "cancel" },
            {
              text: "Bỏ",
              style: "destructive",
              onPress: async () => {
                try {
                  await api(`/api/study/languages/${item.language}`, { method: "DELETE" });
                } catch (e) {
                  setErr(e.message);
                }
                const d = await load(true);
                if (d && !d.languages.length) {
                  setSetup({ initial: null });
                  setView("setup");
                }
              },
            },
          ]),
      },
      { text: "Đóng", style: "cancel" },
    ]);
  };

  if (view === "loading" || view === "fetching") {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={INK} size="large" />
        <Text style={[styles.body, { color: colors.textMuted, marginTop: 12 }]}>
          {view === "fetching" ? "AI đang chọn từ cho bạn" : "Đang mở sổ từ"}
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
        <PrimaryBtn label="Thử lại" icon="refresh" color={INK} onPress={() => load()} />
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
  if (view === "play" && session) {
    const cat = data.catalog[session.lang.language];
    return (
      <PracticeRunner
        key={session.key}
        items={session.words}
        title={session.kind === "review" ? `Ôn ${cat.name.toLowerCase()}` : cat.name}
        colors={colors}
        accent={INK}
        autoNextOnRight
        onAnswer={onAnswer}
        onExit={backHome}
        renderPrompt={(w) => (
          <Paper ring holeColor={colors.card} style={styles.flashcard}>
            <View style={styles.flashBody}>
              <Text style={styles.headword} adjustsFontSizeToFit numberOfLines={2}>
                {w.word}
              </Text>
              {!!w.phonetic && <Text style={styles.phonetic}>{w.phonetic}</Text>}
              <Text style={styles.ask}>Nghĩa của từ này là gì?</Text>
            </View>
          </Paper>
        )}
        renderNote={(w) => (
          <>
            <Text style={[styles.noteText, { color: colors.text }]}>
              <Text style={{ fontFamily: SERIF, fontWeight: "700" }}>{w.word}</Text>: {w.meaning}
            </Text>
            {!!w.example && <Text style={[styles.noteText, { color: colors.textMuted, fontStyle: "italic" }]}>{w.example}</Text>}
          </>
        )}
        doneActions={
          <View style={styles.rowBtns}>
            <PrimaryBtn label="Học thêm" color={INK} onPress={() => start(session.lang, "learn")} />
            <LineBtn label="Về sổ từ" color={INK} onPress={backHome} />
          </View>
        }
      />
    );
  }
  // home
  const langs = data?.languages || [];
  return (
    <ScrollView contentContainerStyle={styles.panelScroll} showsVerticalScrollIndicator={false}>
      <Text style={[styles.h1, { color: colors.text }]}>Sổ từ của bạn</Text>
      <Text style={[styles.body, { color: colors.textMuted }]}>
        Trả lời đúng thì từ được cất vào sổ, 3 ngày sau sẽ nhắc bạn ôn lại.
      </Text>
      {!!err && <Text style={[styles.err, { color: PEN_RED }]}>{err}</Text>}
      {langs.map((l) => (
        <LanguageDeck
          key={l.language}
          item={l}
          cat={data.catalog[l.language]}
          colors={colors}
          onLearn={() => start(l, "learn")}
          onReview={() => start(l, "review")}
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
          <Ionicons name="add" size={22} color={INK} />
          <Text style={[styles.addText, { color: colors.text }]}>{langs.length ? "Thêm ngôn ngữ thứ hai" : "Thêm ngôn ngữ"}</Text>
        </TouchableOpacity>
      )}
    </ScrollView>
  );
}

/* ───────────────────────── Khung TRẮC NGHIỆM ───────────────────────── */
const QUIZ_COUNTS = [5, 10, 15];
function QuizPanel({ api, colors }) {
  const [view, setView] = useState("input"); // input | loading | play
  const [content, setContent] = useState("");
  const [count, setCount] = useState(10);
  const [quiz, setQuiz] = useState(null);
  const [err, setErr] = useState("");

  const create = async () => {
    Keyboard.dismiss();
    tap();
    setErr("");
    setView("loading");
    try {
      const r = await api("/api/study/quiz", { method: "POST", body: JSON.stringify({ content: content.trim(), count }) });
      const body = String(r.text || "").replace(/^:::quiz[^\n]*\n/, "").replace(/\n?:::\s*$/, "");
      const questions = parseQuizBody(body).filter((q) => q.options.length === 4);
      if (!questions.length) throw new Error("AI trả đề sai định dạng, bấm Ra đề lần nữa.");
      setQuiz({ title: r.title || "Trắc nghiệm", questions, key: Date.now() });
      setView("play");
    } catch (e) {
      setErr(e.message);
      setView("input");
    }
  };

  if (view === "loading") {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={SHEET} size="large" />
        <Text style={[styles.body, { color: colors.textMuted, marginTop: 12 }]}>AI đang ra đề</Text>
      </View>
    );
  }
  if (view === "play" && quiz) {
    return (
      <PracticeRunner
        key={quiz.key}
        items={quiz.questions}
        title={quiz.title}
        colors={colors}
        accent={SHEET}
        onExit={() => setView("input")}
        renderPrompt={(q) => (
          <Paper style={styles.qCard} top={14 + LINE}>
            <Text style={styles.qText}>{q.q}</Text>
          </Paper>
        )}
        renderNote={(q) => (q.explain ? <Text style={[styles.noteText, { color: colors.text }]}>{q.explain}</Text> : null)}
        doneActions={
          <View style={styles.rowBtns}>
            <PrimaryBtn label="Làm lại đề" color={SHEET} onPress={() => setQuiz((z) => ({ ...z, key: Date.now() }))} />
            <LineBtn label="Đề mới" color={SHEET} onPress={() => setView("input")} />
          </View>
        }
      />
    );
  }
  return (
    <ScrollView contentContainerStyle={styles.panelScroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <Text style={[styles.h1, { color: colors.text }]}>Ra đề từ bài học</Text>
      <Text style={[styles.body, { color: colors.textMuted }]}>
        Nhập một chủ đề hoặc dán nội dung bài, AI ra câu hỏi 4 đáp án và giải thích từng câu.
      </Text>
      <Paper style={styles.inputPaper} top={14 + LINE}>
        <TextInput
          value={content}
          onChangeText={setContent}
          placeholder="Ví dụ: Cách mạng tháng Tám năm 1945"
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
              key={n}
              activeOpacity={0.8}
              onPress={() => {
                tap();
                setCount(n);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${n} câu`}
              style={[styles.countTile, { borderColor: on ? SHEET : colors.border, backgroundColor: on ? SHEET : colors.card }]}
            >
              <Text style={[styles.countNum, { color: on ? "#fff" : colors.text }]}>{n}</Text>
              <Text style={[styles.countUnit, { color: on ? "rgba(255,255,255,0.8)" : colors.textMuted }]}>câu</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      {!!err && <Text style={[styles.err, { color: PEN_RED }]}>{err}</Text>}
      <PrimaryBtn label="Ra đề" icon="sparkles" color={SHEET} disabled={content.trim().length < 2} onPress={create} />
    </ScrollView>
  );
}

/* ───────────────────────── Mặt thẻ của 2 nút chế độ ───────────────────────── */
// Từ vựng: một thẻ từ có khoen, nghiêng nhẹ, nằm trên một thẻ khác.
const VocabFace = ({ sample }) => (
  <View style={styles.faceArt} pointerEvents="none">
    <View style={[styles.faceCard, styles.faceCardBack]} />
    <View style={[styles.faceCard, { transform: [{ rotate: "-4deg" }] }]}>
      <View style={styles.faceHole} />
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
const QuizFace = () => (
  <View style={styles.faceArt} pointerEvents="none">
    <View style={[styles.faceCard, styles.sheet, { transform: [{ rotate: "3deg" }] }]}>
      {[1, 0, 2].map((fill, row) => (
        <View key={row} style={styles.sheetRow}>
          <Text style={styles.sheetNum}>{row + 1}</Text>
          {LETTERS.map((l, c) => (
            <View key={l} style={[styles.sheetBubble, c === fill && styles.sheetBubbleOn]}>
              <Text style={[styles.sheetBubbleText, c === fill && { color: "#fff" }]}>{l}</Text>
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
  const cardOp = morph.interpolate({ inputRange: [0, 0.4], outputRange: [1, 0], extrapolate: "clamp" });
  const pillOp = morph.interpolate({ inputRange: [0.55, 1], outputRange: [0, 1], extrapolate: "clamp" });
  return (
    <Animated.View style={[styles.flex, styles.btnShadow, { shadowColor: m.color, transform: [{ scale: pulse }] }]}>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={selected ? `Đóng ${m.label}` : m.label}
        style={styles.flex}
      >
        {({ pressed }) => (
          <View style={[styles.modeBtn, { backgroundColor: m.color, transform: [{ scale: pressed ? 0.97 : 1 }] }]}>
            <Animated.View pointerEvents="none" style={[styles.modeCard, { opacity: cardOp }]}>
              {k === "vocab" ? <VocabFace sample={sample} /> : <QuizFace />}
              <Text style={styles.modeLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                {m.label}
              </Text>
              <Text style={styles.modeSub} numberOfLines={1}>
                {caption}
              </Text>
            </Animated.View>
            <Animated.View pointerEvents="none" style={[styles.modePill, { opacity: pillOp }]}>
              <View style={styles.pillIcon}>
                <Ionicons name={m.icon} size={16} color="#fff" />
              </View>
              <Text style={styles.pillLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                {m.label}
              </Text>
              {selected && <Ionicons name="close" size={18} color="rgba(255,255,255,0.9)" />}
            </Animated.View>
          </View>
        )}
      </Pressable>
    </Animated.View>
  );
});

/* ───────────────────────── TAB ───────────────────────── */
const StudyTab = memo(function StudyTab({ token, apiBase, authFetch, active = true, bottomPad = 110 }) {
  const { colors } = useTheme();
  const api = useApi(token, apiBase, authFetch);
  const reduceMotion = useReduceMotion();
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [mode, setMode] = useState(null); // null | "vocab" | "quiz"
  const [shown, setShown] = useState(null); // chế độ đang vẽ trong khung (giữ lại lúc khung đang đóng)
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
  const idleTop = H ? Math.max(8, H * 0.42 - BTN_H / 2) : 0;

  // Lấy tình hình ngôn ngữ khi mở tab (ở màn hình đầu)
  useEffect(() => {
    if (!active || mode || !token) return;
    api("/api/study/languages").then(setLangInfo).catch(() => {});
  }, [active, mode, token, api]);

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
      return { l, t: H - DOCK_H / 2 - me.h / 2, w: me.w, h: me.h, m: 1 };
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
      setTimeout(() => setShown(next), 150);
    } else {
      Keyboard.dismiss();
      Animated.parallel([
        Animated.timing(frame, { toValue: 0, duration: 180, useNativeDriver: true }),
        ...moveTo(null),
        Animated.timing(idle, { toValue: 1, duration: 300, delay: 200, useNativeDriver: true }),
      ]).start(() => setShown(null));
    }
    setMode(next);
  };

  // Chữ trên 2 thẻ + ghi chú dưới thẻ, theo dữ liệu thật
  const langs = langInfo?.languages || [];
  const catalog = langInfo?.catalog || {};
  const firstLang = langs[0] && catalog[langs[0].language];
  const sample = firstLang ? { word: firstLang.native, sub: firstLang.name } : { word: "Từ vựng", sub: "Mỗi ngày vài từ mới" };
  const vocabCaption = langs.length
    ? langs.map((l) => catalog[l.language]?.name).filter(Boolean).join(" và ")
    : "Chọn ngôn ngữ để bắt đầu";
  const dueTotal = langs.reduce((s, l) => s + (l.due || 0), 0);
  const idleNote = !langInfo
    ? ""
    : dueTotal > 0
      ? `Có ${dueTotal} từ đến hạn ôn hôm nay.`
      : langs.length
        ? `Đã thuộc ${langs.reduce((s, l) => s + (l.learned || 0), 0)} từ. Mỗi ngày thêm một chút.`
        : "Bạn chưa thêm ngôn ngữ nào. Chạm Học từ vựng để chọn.";

  const frameStyle = {
    opacity: frame,
    transform: [{ translateY: frame.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) }],
  };
  const onLanguages = useCallback((d) => setLangInfo(d), []);

  return (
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
            {!!idleNote && (
              <Animated.Text
                pointerEvents="none"
                style={[styles.idleNote, { color: colors.textMuted, top: idleTop + BTN_H + 22, opacity: idle }]}
              >
                {idleNote}
              </Animated.Text>
            )}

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
                style={[styles.frame, { bottom: DOCK_H + 4, backgroundColor: colors.card, borderColor: colors.border }, frameStyle]}
              >
                <View style={[styles.frameEdge, { backgroundColor: MODES[shown].color }]} />
                {shown === "vocab" ? (
                  <VocabPanel api={api} colors={colors} onLanguages={onLanguages} />
                ) : (
                  <QuizPanel api={api} colors={colors} />
                )}
              </Animated.View>
            )}
          </>
        )}
      </View>
    </View>
  );
});

export default StudyTab;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 6 },
  headerTitle: { fontSize: 30, fontWeight: "800", letterSpacing: -0.4 },
  headerSub: { fontSize: 15, marginTop: 2 },
  idleNote: { position: "absolute", left: GAP + 2, right: GAP, fontSize: 14, lineHeight: 20 },

  /* nút chế độ */
  btnShadow: { shadowOpacity: 0.35, shadowRadius: 16, shadowOffset: { width: 0, height: 10 }, borderRadius: 24 },
  modeBtn: { flex: 1, borderRadius: 24, overflow: "hidden" },
  modeCard: { position: "absolute", left: 0, top: 0, right: 0, bottom: 0, padding: 14, justifyContent: "flex-end" },
  modeLabel: { color: "#fff", fontSize: 19, fontWeight: "800", letterSpacing: -0.2 },
  modeSub: { color: "rgba(255,255,255,0.78)", fontSize: 12.5, marginTop: 2, fontWeight: "600" },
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
    backgroundColor: "rgba(255,255,255,0.2)",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 10,
  },
  pillLabel: { flex: 1, color: "#fff", fontSize: 15, fontWeight: "800" },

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
  faceCardBack: { backgroundColor: "rgba(255,255,255,0.35)", transform: [{ rotate: "5deg" }, { translateX: 6 }] },
  faceHole: { position: "absolute", left: 10, top: 10, width: 10, height: 10, borderRadius: 5, backgroundColor: INK },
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
  sheetNum: { width: 12, fontSize: 11, fontWeight: "800", color: SHEET },
  sheetBubble: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: SHEET,
    alignItems: "center",
    justifyContent: "center",
  },
  sheetBubbleOn: { backgroundColor: PAPER_INK, borderColor: PAPER_INK },
  sheetBubbleText: { fontSize: 9.5, fontWeight: "800", color: SHEET },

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
  langRow: { flexDirection: "row", alignItems: "center", borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12 },
  flag: { fontSize: 22, marginRight: 12 },
  langName: { fontSize: 16, fontWeight: "700", flex: 1 },
  langNative: { fontFamily: SERIF, fontSize: 15, maxWidth: "40%" },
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

  deck: { marginTop: 16 },
  deckBody: { paddingLeft: 48, paddingRight: 16, paddingTop: 14, paddingBottom: 16 },
  deckHead: { flexDirection: "row", alignItems: "center", gap: 10, height: LINE + 14 },
  deckFlag: { fontSize: 24 },
  deckName: { fontSize: 17, fontWeight: "800", color: PAPER_INK },
  deckNative: { fontFamily: SERIF, fontSize: 13.5, color: PAPER_MUTED },
  deckLine: { fontSize: 14, lineHeight: LINE, color: PAPER_INK },
  deckBtns: { flexDirection: "row", gap: 10, marginTop: 8 },
  deckBtn: { flex: 1, marginTop: 4, paddingVertical: 12 },
  addSlot: {
    marginTop: 16,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderRadius: 14,
    paddingVertical: 18,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  addText: { fontSize: 15, fontWeight: "700" },

  /* phiên luyện */
  playScroll: { padding: 18, paddingTop: 18, paddingBottom: 28 },
  playHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8, gap: 12 },
  playTitle: { flex: 1, fontSize: 13.5, fontWeight: "600" },
  stopText: { fontSize: 14, fontWeight: "700" },
  progressRow: { flexDirection: "row", gap: 3, marginBottom: 16 },
  progressSeg: { flex: 1, height: 4, borderRadius: 2 },
  flashcard: { marginTop: 6 },
  flashBody: { paddingLeft: 48, paddingRight: 18, paddingTop: 22, paddingBottom: 18, minHeight: 156, justifyContent: "center" },
  headword: { fontFamily: SERIF, fontSize: 40, fontWeight: "700", color: PAPER_INK },
  phonetic: { fontSize: 16, color: PAPER_MUTED, marginTop: 2 },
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
  strike: { textDecorationLine: "line-through", textDecorationColor: PEN_RED },

  note: { marginTop: 16, borderLeftWidth: 3, paddingLeft: 12, paddingVertical: 2 },
  noteTitle: { fontSize: 15, fontWeight: "800" },
  noteText: { fontSize: 14.5, lineHeight: 21, marginTop: 3 },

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
  primaryBtnText: { color: "#fff", fontSize: 15.5, fontWeight: "800" },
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
