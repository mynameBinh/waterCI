// Tab "Học tập": học từ vựng hằng ngày + tạo trắc nghiệm bằng AI (backend: integrations/study.py).
//
// Bố cục
//  - Lúc đầu: 2 nút to "Học từ vựng" và "Tạo trắc nghiệm" nằm cạnh nhau ở giữa, xung quanh có chữ / ký hiệu bay lơ lửng.
//  - Bấm 1 nút: nút đó to dần và trượt ra giữa, nút kia nhỏ dần; rồi cả 2 trượt xuống đáy để nhường chỗ cho một khung ở giữa.
//    Ở đáy: chạm nút nhỏ để đổi chế độ, chạm nút đang chọn (hoặc dấu X trên khung) để quay về màn hình đầu.
//  - Từ vựng: chưa chọn ngôn ngữ thì chọn + lưu (server nhớ). Mỗi từ 4 đáp án 2x2. Đúng -> lưu vào bảng từ đã học (không ra lại,
//    3 ngày sau vào phần Ôn tập, tối đa 10 từ ngẫu nhiên). Sai -> ghi nhớ, cuối phiên làm lại các câu sai.
//  - Trắc nghiệm: nhập chủ đề / dán nội dung -> AI ra đề (khối :::quiz, tách bằng parseQuizBody như thẻ QuizCard trong chat),
//    chơi cùng kiểu khung, cuối phiên làm lại câu sai.
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Easing,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import * as Haptics from "expo-haptics";

import { useTheme } from "../context/ThemeContext";
import { useApi } from "../hooks/useApi";
import { parseQuizBody } from "../components/fileTools/exportMeta";

const OK = "#2FA56B";
const BAD = "#E5586A";
const LETTERS = ["A", "B", "C", "D"];
const MODES = {
  vocab: {
    label: "Học từ vựng",
    sub: "Mỗi ngày vài từ mới",
    icon: "language",
    grad: ["#2EC4B6", "#3A86FF"],
    glyphs: ["A", "あ", "한", "文", "é", "ß", "Ж", "ñ"],
  },
  quiz: {
    label: "Tạo trắc nghiệm",
    sub: "AI ra đề cho bạn",
    icon: "help-buoy",
    grad: ["#9B5DE5", "#F15BB5"],
    glyphs: ["?", "✓", "A", "B", "C", "D", "!", "★"],
  },
};
const ORDER = ["vocab", "quiz"];
const GAP = 16;
const BTN_H = 176;
const SEL_SCALE = 0.56; // cỡ nút đang chọn khi nằm ở đáy
const OTHER_SCALE = 0.36; // cỡ nút còn lại ở đáy

const tint = (hex, a) => hex + Math.round(a).toString(16).padStart(2, "0");
const tap = () => Haptics.selectionAsync().catch(() => {});

/* ───────────────────────── Ký hiệu bay lơ lửng quanh nút ───────────────────────── */
const FloatGlyph = memo(function FloatGlyph({ ch, x, y, size, delay, color, live }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!live) {
      v.stopAnimation();
      return undefined;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(delay),
        Animated.timing(v, { toValue: 1, duration: 2600, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(v, { toValue: 0, duration: 2600, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [live, v, delay]);
  return (
    <Animated.Text
      pointerEvents="none"
      style={{
        position: "absolute",
        left: x,
        top: y,
        fontSize: size,
        fontWeight: "800",
        color,
        opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.25, 0.75] }),
        transform: [
          { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [6, -10] }) },
          { rotate: v.interpolate({ inputRange: [0, 1], outputRange: ["-8deg", "8deg"] }) },
        ],
      }}
    >
      {ch}
    </Animated.Text>
  );
});

// Vòng sáng "thở" phía sau nút.
const Halo = memo(function Halo({ color, w, h, live }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!live) return undefined;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1, duration: 1800, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(v, { toValue: 0, duration: 1800, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [live, v]);
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: "absolute",
        left: -8,
        top: -8,
        width: w + 16,
        height: h + 16,
        borderRadius: 34,
        backgroundColor: tint(color, 40),
        opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0.9] }),
        transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.97, 1.04] }) }],
      }}
    />
  );
});

/* ───────────────────────── Một câu hỏi: đề + 4 đáp án 2x2 ───────────────────────── */
const AnswerTile = memo(function AnswerTile({ i, text, state, dim, disabled, onPress, colors }) {
  const press = useRef(new Animated.Value(1)).current;
  const pop = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (state === "idle") return;
    pop.setValue(0.6);
    Animated.spring(pop, { toValue: 1, friction: 4, tension: 170, useNativeDriver: true }).start();
  }, [state, pop]);
  const to = (val) => Animated.spring(press, { toValue: val, friction: 7, tension: 220, useNativeDriver: true }).start();
  const bg = state === "right" ? tint(OK, 30) : state === "wrong" ? tint(BAD, 30) : colors.card;
  const bd = state === "right" ? OK : state === "wrong" ? BAD : colors.primaryBorder || colors.border;
  const badgeBg = state === "right" ? OK : state === "wrong" ? BAD : colors.primarySoft;
  return (
    <Animated.View style={[styles.tileWrap, { opacity: dim ? 0.45 : 1, transform: [{ scale: press }] }]}>
      <Pressable
        disabled={disabled}
        onPress={onPress}
        onPressIn={() => to(0.95)}
        onPressOut={() => to(1)}
        accessibilityRole="button"
        accessibilityLabel={`Đáp án ${LETTERS[i]}: ${text}`}
        style={[styles.tile, { backgroundColor: bg, borderColor: bd }]}
      >
        <Animated.View style={[styles.tileBadge, { backgroundColor: badgeBg, transform: [{ scale: pop }] }]}>
          {state === "right" ? (
            <Ionicons name="checkmark" size={15} color="#fff" />
          ) : state === "wrong" ? (
            <Ionicons name="close" size={15} color="#fff" />
          ) : (
            <Text style={[styles.tileLetter, { color: colors.primaryText || colors.primary }]}>{LETTERS[i]}</Text>
          )}
        </Animated.View>
        <Text style={[styles.tileText, { color: colors.text }]} numberOfLines={4}>
          {text}
        </Text>
      </Pressable>
    </Animated.View>
  );
});

// Chạy một phiên: hết lượt thì làm lại các câu sai, tới khi đúng hết. renderPrompt(item) vẽ phần đề.
// onAnswer(item, correct, round) báo kết quả (round 0 = lượt đầu). renderFeedback(item, correct) -> nội dung dưới đáp án.
function PracticeRunner({ items, renderPrompt, renderFeedback, onAnswer, colors, accent, doneActions, autoNextOnRight }) {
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
    Animated.timing(anim, { toValue: 1, duration: 280, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [anim]);

  const next = useCallback(() => {
    clearTimeout(timer.current);
    if (idx + 1 < queue.length) {
      setIdx(idx + 1);
      setPicked(null);
      slideIn();
      return;
    }
    setPicked(null);
    setPhase(wrongs.current.length ? "retry" : "done");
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
    if (correct && autoNextOnRight) timer.current = setTimeout(next, 1100);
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
    transform: [{ translateX: anim.interpolate({ inputRange: [0, 1], outputRange: [28, 0] }) }],
  };

  if (phase === "retry") {
    return (
      <Animated.View style={[styles.center, animStyle]}>
        <Ionicons name="refresh-circle" size={56} color={accent} />
        <Text style={[styles.bigTitle, { color: colors.text }]}>Còn {wrongs.current.length} câu chưa đúng</Text>
        <Text style={[styles.muted, { color: colors.textMuted }]}>Làm lại để nhớ chắc hơn nhé!</Text>
        <PrimaryBtn label="Làm lại câu sai" icon="play" color={accent} onPress={startRetry} />
      </Animated.View>
    );
  }
  if (phase === "done") {
    const total = items.length;
    const pct = total ? Math.round((firstRight.current / total) * 100) : 0;
    return (
      <Animated.View style={[styles.center, animStyle]}>
        <View style={[styles.scoreRing, { borderColor: accent }]}>
          <Text style={[styles.scoreNum, { color: accent }]}>{pct}%</Text>
        </View>
        <Text style={[styles.bigTitle, { color: colors.text }]}>
          {pct >= 80 ? "Xuất sắc!" : pct >= 50 ? "Làm tốt lắm!" : "Cố lên, lần sau sẽ tốt hơn!"}
        </Text>
        <Text style={[styles.muted, { color: colors.textMuted }]}>
          Đúng ngay lần đầu {firstRight.current}/{total} câu
        </Text>
        {doneActions}
      </Animated.View>
    );
  }
  if (!item) return null;
  const answered = picked !== null;
  const correct = answered && picked === item.answer;
  return (
    <ScrollView contentContainerStyle={styles.playScroll} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
      <View style={styles.progressRow}>
        {queue.map((_, i) => (
          <View
            key={i}
            style={[
              styles.progressSeg,
              { backgroundColor: i < idx || (i === idx && answered) ? accent : i === idx ? tint(accent, 120) : colors.border },
            ]}
          />
        ))}
      </View>
      {round > 0 && <Text style={[styles.roundTag, { color: BAD }]}>Làm lại câu sai · lượt {round + 1}</Text>}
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
              />
            );
          })}
        </View>
        {answered && (
          <View style={[styles.feedback, { backgroundColor: tint(correct ? OK : BAD, 28) }]}>
            <Ionicons name={correct ? "happy-outline" : "bulb-outline"} size={18} color={correct ? OK : BAD} />
            <View style={{ flex: 1, marginLeft: 8 }}>
              <Text style={[styles.feedbackTitle, { color: correct ? OK : BAD }]}>
                {correct ? "Chính xác!" : `Đáp án đúng: ${LETTERS[item.answer]}`}
              </Text>
              {renderFeedback?.(item, correct)}
            </View>
          </View>
        )}
        {answered && !(correct && autoNextOnRight) && (
          <PrimaryBtn label={idx + 1 < queue.length ? "Câu tiếp" : "Xong lượt"} icon="arrow-forward" color={accent} onPress={next} />
        )}
      </Animated.View>
    </ScrollView>
  );
}

const PrimaryBtn = ({ label, icon, color, onPress, disabled, loading, style }) => (
  <TouchableOpacity
    activeOpacity={0.85}
    disabled={disabled || loading}
    onPress={onPress}
    accessibilityRole="button"
    accessibilityLabel={label}
    style={[styles.primaryBtn, { backgroundColor: color, opacity: disabled ? 0.45 : 1 }, style]}
  >
    {loading ? <ActivityIndicator color="#fff" /> : icon ? <Ionicons name={icon} size={17} color="#fff" /> : null}
    <Text style={styles.primaryBtnText}>{label}</Text>
  </TouchableOpacity>
);

const GhostBtn = ({ label, icon, color, onPress, style }) => (
  <TouchableOpacity
    activeOpacity={0.75}
    onPress={onPress}
    accessibilityRole="button"
    accessibilityLabel={label}
    style={[styles.ghostBtn, { borderColor: color }, style]}
  >
    {icon ? <Ionicons name={icon} size={16} color={color} /> : null}
    <Text style={[styles.ghostBtnText, { color }]}>{label}</Text>
  </TouchableOpacity>
);

const Chip = ({ label, on, color, onPress, colors }) => (
  <TouchableOpacity
    activeOpacity={0.8}
    onPress={onPress}
    accessibilityRole="button"
    accessibilityState={{ selected: on }}
    style={[styles.chip, { borderColor: on ? color : colors.border, backgroundColor: on ? tint(color, 36) : colors.card }]}
  >
    <Text style={[styles.chipText, { color: on ? color : colors.text }]}>{label}</Text>
  </TouchableOpacity>
);

/* ───────────────────────── Khung TỪ VỰNG ───────────────────────── */
function VocabPanel({ api, colors }) {
  const accent = MODES.vocab.grad[1];
  const [view, setView] = useState("loading"); // loading | pick | home | fetching | play | error
  const [profile, setProfile] = useState(null);
  const [langs, setLangs] = useState({});
  const [levels, setLevels] = useState({});
  const [draft, setDraft] = useState({ language: null, level: "beginner" });
  const [stats, setStats] = useState({ learned: 0, due: 0 });
  const [session, setSession] = useState(null); // { kind: "learn" | "review", words }
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);

  const loadStats = useCallback(() => api("/api/study/stats").then(setStats).catch(() => {}), [api]);

  const load = useCallback(async () => {
    setView("loading");
    try {
      const p = await api("/api/study/profile");
      setLangs(p.languages || {});
      setLevels(p.levels || {});
      if (!p.language) {
        setView("pick");
        return;
      }
      setProfile(p);
      setDraft({ language: p.language, level: p.level || "beginner" });
      await loadStats();
      setView("home");
    } catch (e) {
      setErr(e.message);
      setView("error");
    }
  }, [api, loadStats]);

  useEffect(() => {
    load();
  }, [load]);

  const saveProfile = async () => {
    if (!draft.language) return;
    setSaving(true);
    try {
      const p = await api("/api/study/profile", { method: "PUT", body: JSON.stringify(draft) });
      setProfile(p);
      await loadStats();
      setView("home");
    } catch (e) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  };

  const start = async (kind) => {
    tap();
    setView("fetching");
    setErr("");
    try {
      const data =
        kind === "review"
          ? await api("/api/study/vocab/review")
          : await api("/api/study/vocab/session", { method: "POST", body: JSON.stringify({ count: 10 }) });
      if (!data.words?.length) throw new Error(kind === "review" ? "Chưa có từ nào cần ôn." : "AI chưa ra được từ, thử lại nhé.");
      setSession({ kind, words: data.words, key: Date.now() });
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
        if (!correct) return;
        // đúng (kể cả khi làm lại câu sai) -> lưu, không ra lại; 3 ngày sau vào Ôn tập
        api("/api/study/vocab/learned", {
          method: "POST",
          body: JSON.stringify({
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

  if (view === "loading" || view === "fetching") {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={accent} size="large" />
        <Text style={[styles.muted, { color: colors.textMuted, marginTop: 12 }]}>
          {view === "fetching" ? "AI đang chọn từ cho bạn…" : "Đang tải…"}
        </Text>
      </View>
    );
  }
  if (view === "error") {
    return (
      <View style={styles.center}>
        <Ionicons name="cloud-offline-outline" size={44} color={colors.textMuted} />
        <Text style={[styles.muted, { color: colors.textMuted }]}>{err}</Text>
        <PrimaryBtn label="Thử lại" icon="refresh" color={accent} onPress={load} />
      </View>
    );
  }
  if (view === "pick") {
    return (
      <ScrollView contentContainerStyle={styles.pickScroll} showsVerticalScrollIndicator={false}>
        <Text style={[styles.bigTitle, { color: colors.text, textAlign: "left" }]}>Bạn muốn học tiếng gì?</Text>
        <Text style={[styles.muted, { color: colors.textMuted, textAlign: "left" }]}>
          Lựa chọn được lưu lại để AI nhớ và ra từ phù hợp mỗi ngày.
        </Text>
        <View style={styles.chipWrap}>
          {Object.entries(langs).map(([k, v]) => (
            <Chip key={k} label={v} on={draft.language === k} color={accent} colors={colors}
              onPress={() => { tap(); setDraft((d) => ({ ...d, language: k })); }} />
          ))}
        </View>
        <Text style={[styles.label, { color: colors.text }]}>Trình độ</Text>
        <View style={styles.chipWrap}>
          {Object.entries(levels).map(([k, v]) => (
            <Chip key={k} label={v} on={draft.level === k} color={accent} colors={colors}
              onPress={() => { tap(); setDraft((d) => ({ ...d, level: k })); }} />
          ))}
        </View>
        {!!err && <Text style={[styles.err, { color: BAD }]}>{err}</Text>}
        <PrimaryBtn label="Lưu" icon="checkmark" color={accent} disabled={!draft.language} loading={saving} onPress={saveProfile} />
        {profile && <GhostBtn label="Huỷ" color={colors.textMuted} onPress={() => setView("home")} />}
      </ScrollView>
    );
  }
  if (view === "play" && session) {
    return (
      <PracticeRunner
        key={session.key}
        items={session.words}
        colors={colors}
        accent={accent}
        autoNextOnRight
        onAnswer={onAnswer}
        renderPrompt={(w) => (
          <View style={styles.wordBox}>
            <Text style={[styles.kindTag, { color: accent }]}>{session.kind === "review" ? "ÔN TẬP" : "TỪ MỚI"}</Text>
            <Text style={[styles.word, { color: colors.text }]} adjustsFontSizeToFit numberOfLines={2}>
              {w.word}
            </Text>
            {!!w.phonetic && <Text style={[styles.phonetic, { color: colors.textMuted }]}>{w.phonetic}</Text>}
            <Text style={[styles.muted, { color: colors.textMuted }]}>Nghĩa của từ này là gì?</Text>
          </View>
        )}
        renderFeedback={(w) => (
          <>
            <Text style={[styles.feedbackText, { color: colors.text }]}>
              {w.word} = {w.meaning}
            </Text>
            {!!w.example && <Text style={[styles.feedbackText, { color: colors.textMuted, fontStyle: "italic" }]}>“{w.example}”</Text>}
          </>
        )}
        doneActions={
          <View style={styles.rowBtns}>
            <PrimaryBtn label="Học tiếp" icon="add" color={accent} onPress={() => start("learn")} />
            <GhostBtn label="Xong" color={accent} onPress={() => { loadStats(); setView("home"); }} />
          </View>
        }
      />
    );
  }
  // home
  return (
    <ScrollView contentContainerStyle={styles.homeScroll} showsVerticalScrollIndicator={false}>
      <View style={[styles.langBadge, { backgroundColor: tint(accent, 30) }]}>
        <Ionicons name="globe-outline" size={16} color={accent} />
        <Text style={[styles.langBadgeText, { color: accent }]}>
          {langs[profile?.language] || profile?.language} · {levels[profile?.level] || profile?.level}
        </Text>
        <TouchableOpacity onPress={() => { setErr(""); setView("pick"); }} hitSlop={8} accessibilityLabel="Đổi ngôn ngữ">
          <Text style={[styles.langChange, { color: accent }]}>Đổi</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.statRow}>
        <View style={[styles.stat, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.statNum, { color: colors.text }]}>{stats.learned}</Text>
          <Text style={[styles.statLabel, { color: colors.textMuted }]}>từ đã thuộc</Text>
        </View>
        <View style={[styles.stat, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.statNum, { color: stats.due ? "#F2A33A" : colors.text }]}>{stats.due}</Text>
          <Text style={[styles.statLabel, { color: colors.textMuted }]}>từ cần ôn</Text>
        </View>
      </View>
      {!!err && <Text style={[styles.err, { color: BAD }]}>{err}</Text>}
      <PrimaryBtn label="Học 10 từ mới" icon="sparkles" color={accent} onPress={() => start("learn")} />
      {stats.due > 0 ? (
        <GhostBtn label={`Ôn tập (${Math.min(10, stats.due)} từ)`} icon="refresh" color="#F2A33A" onPress={() => start("review")} />
      ) : (
        <Text style={[styles.hint, { color: colors.textMuted }]}>
          Từ bạn trả lời đúng sẽ được nhắc ôn lại sau 3 ngày.
        </Text>
      )}
    </ScrollView>
  );
}

/* ───────────────────────── Khung TRẮC NGHIỆM ───────────────────────── */
const COUNTS = [5, 10, 15];
function QuizPanel({ api, colors }) {
  const accent = MODES.quiz.grad[0];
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
      if (!questions.length) throw new Error("AI trả đề chưa đúng định dạng, thử lại nhé.");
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
        <ActivityIndicator color={accent} size="large" />
        <Text style={[styles.muted, { color: colors.textMuted, marginTop: 12 }]}>AI đang ra đề…</Text>
      </View>
    );
  }
  if (view === "play" && quiz) {
    return (
      <PracticeRunner
        key={quiz.key}
        items={quiz.questions}
        colors={colors}
        accent={accent}
        renderPrompt={(q) => (
          <View style={styles.qBox}>
            <Text style={[styles.kindTag, { color: accent }]} numberOfLines={1}>{quiz.title.toUpperCase()}</Text>
            <Text style={[styles.qText, { color: colors.text }]}>{q.q}</Text>
          </View>
        )}
        renderFeedback={(q) => (q.explain ? <Text style={[styles.feedbackText, { color: colors.text }]}>{q.explain}</Text> : null)}
        doneActions={
          <View style={styles.rowBtns}>
            <PrimaryBtn label="Làm lại" icon="refresh" color={accent} onPress={() => setQuiz((z) => ({ ...z, key: Date.now() }))} />
            <GhostBtn label="Đề mới" icon="create-outline" color={accent} onPress={() => setView("input")} />
          </View>
        }
      />
    );
  }
  return (
    <ScrollView contentContainerStyle={styles.pickScroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <Text style={[styles.bigTitle, { color: colors.text, textAlign: "left" }]}>Ôn bài bằng trắc nghiệm</Text>
      <Text style={[styles.muted, { color: colors.textMuted, textAlign: "left" }]}>
        Nhập chủ đề hoặc dán nội dung bài học, AI sẽ ra đề 4 đáp án cho bạn.
      </Text>
      <TextInput
        value={content}
        onChangeText={setContent}
        placeholder="Ví dụ: Chiến tranh thế giới thứ 2, hoặc dán đoạn bài học…"
        placeholderTextColor={colors.textMuted}
        multiline
        maxLength={20000}
        style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.card }]}
      />
      <Text style={[styles.label, { color: colors.text }]}>Số câu</Text>
      <View style={styles.chipWrap}>
        {COUNTS.map((n) => (
          <Chip key={n} label={`${n} câu`} on={count === n} color={accent} colors={colors} onPress={() => { tap(); setCount(n); }} />
        ))}
      </View>
      {!!err && <Text style={[styles.err, { color: BAD }]}>{err}</Text>}
      <PrimaryBtn label="Tạo trắc nghiệm" icon="sparkles" color={accent} disabled={content.trim().length < 2} onPress={create} />
    </ScrollView>
  );
}

/* ───────────────────────── Nút chế độ (to ở giữa / nhỏ ở đáy) ───────────────────────── */
const ModeButton = memo(function ModeButton({ k, w, onPress, live }) {
  const m = MODES[k];
  return (
    <View style={{ width: w, height: BTN_H }}>
      <Halo color={m.grad[0]} w={w} h={BTN_H} live={live} />
      <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={m.label} style={styles.flex}>
        {({ pressed }) => (
          <LinearGradient
            colors={m.grad}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={[styles.modeBtn, { transform: [{ scale: pressed ? 0.96 : 1 }] }]}
          >
            <View style={styles.modeIcon}>
              <Ionicons name={m.icon} size={34} color="#fff" />
            </View>
            <Text style={styles.modeLabel} numberOfLines={2}>{m.label}</Text>
            <Text style={styles.modeSub} numberOfLines={1}>{m.sub}</Text>
          </LinearGradient>
        )}
      </Pressable>
    </View>
  );
});

/* ───────────────────────── TAB ───────────────────────── */
const StudyTab = memo(function StudyTab({ token, apiBase, authFetch, active = true, bottomPad = 110 }) {
  const { colors } = useTheme();
  const api = useApi(token, apiBase, authFetch);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [mode, setMode] = useState(null); // null | "vocab" | "quiz"
  const [shown, setShown] = useState(null); // chế độ đang vẽ trong khung (giữ lại lúc khung đang đóng)

  // giá trị hoạt ảnh của từng nút + khung + lớp trang trí
  const btn = useRef(
    Object.fromEntries(ORDER.map((k) => [k, { x: new Animated.Value(0), y: new Animated.Value(0), s: new Animated.Value(1) }])),
  ).current;
  const frame = useRef(new Animated.Value(0)).current;
  const decor = useRef(new Animated.Value(1)).current;
  const intro = useRef(new Animated.Value(0)).current;

  const { w: W, h: H } = size;
  const bw = W ? (W - GAP * 3) / 2 : 0;
  const idleCx = { vocab: GAP + bw / 2, quiz: W - GAP - bw / 2 };
  const dockH = BTN_H * SEL_SCALE + 20; // vùng đáy dành cho 2 nút đã thu nhỏ

  // nút hiện ra nảy nhẹ mỗi lần mở tab ở màn hình đầu
  const modeRef = useRef(mode);
  modeRef.current = mode;
  useEffect(() => {
    if (!active) return;
    if (modeRef.current) {
      intro.setValue(1);
      return;
    }
    intro.setValue(0);
    Animated.spring(intro, { toValue: 1, friction: 6, tension: 60, useNativeDriver: true }).start();
  }, [active, intro]);

  // Đích của mỗi nút theo chế độ
  const target = useCallback(
    (k, m) => {
      if (!m) return { x: 0, y: 0, s: 1 };
      const bottomCy = H - dockH / 2; // tâm hàng nút ở đáy
      const dy = bottomCy - H / 2;
      if (k === m) return { x: W / 2 - idleCx[k], y: dy, s: SEL_SCALE };
      const selHalf = (bw * SEL_SCALE) / 2;
      const otherHalf = (bw * OTHER_SCALE) / 2;
      const side = ORDER.indexOf(k) < ORDER.indexOf(m) ? -1 : 1; // nút còn lại nằm cùng phía như lúc đầu
      return { x: W / 2 + side * (selHalf + 14 + otherHalf) - idleCx[k], y: dy, s: OTHER_SCALE };
    },
    [W, H, bw, dockH, idleCx.vocab, idleCx.quiz], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const go = useCallback(
    (next) => {
      if (!W) return;
      tap();
      const from = mode;
      const ease = Easing.out(Easing.cubic);
      const anims = [];
      if (!from && next) {
        // 1) nút được chọn to dần + ra giữa, nút kia nhỏ dần  2) cả 2 xuống đáy  3) khung hiện ra
        setShown(next);
        const other = ORDER.find((k) => k !== next);
        const tN = target(next, next);
        const tO = target(other, next);
        Animated.sequence([
          Animated.parallel([
            Animated.timing(decor, { toValue: 0, duration: 260, useNativeDriver: true }),
            Animated.timing(btn[next].s, { toValue: 1.12, duration: 340, easing: ease, useNativeDriver: true }),
            Animated.timing(btn[next].x, { toValue: W / 2 - idleCx[next], duration: 340, easing: ease, useNativeDriver: true }),
            Animated.timing(btn[other].s, { toValue: 0.6, duration: 340, easing: ease, useNativeDriver: true }),
            Animated.timing(btn[other].x, { toValue: tO.x, duration: 340, easing: ease, useNativeDriver: true }),
          ]),
          Animated.parallel([
            Animated.spring(btn[next].y, { toValue: tN.y, friction: 8, tension: 55, useNativeDriver: true }),
            Animated.spring(btn[next].s, { toValue: tN.s, friction: 8, tension: 55, useNativeDriver: true }),
            Animated.spring(btn[other].y, { toValue: tO.y, friction: 8, tension: 55, useNativeDriver: true }),
            Animated.spring(btn[other].s, { toValue: tO.s, friction: 8, tension: 55, useNativeDriver: true }),
            Animated.sequence([
              Animated.delay(160),
              Animated.spring(frame, { toValue: 1, friction: 8, tension: 60, useNativeDriver: true }),
            ]),
          ]),
        ]).start();
        setMode(next);
        return;
      }
      if (from && next) {
        // đổi chế độ khi đang ở đáy: 2 nút đổi chỗ, khung nháy lại
        ORDER.forEach((k) => {
          const t = target(k, next);
          anims.push(Animated.spring(btn[k].x, { toValue: t.x, friction: 8, tension: 60, useNativeDriver: true }));
          anims.push(Animated.spring(btn[k].s, { toValue: t.s, friction: 8, tension: 60, useNativeDriver: true }));
        });
        Animated.parallel([
          ...anims,
          Animated.sequence([
            Animated.timing(frame, { toValue: 0, duration: 160, useNativeDriver: true }),
            Animated.spring(frame, { toValue: 1, friction: 8, tension: 60, useNativeDriver: true }),
          ]),
        ]).start();
        setTimeout(() => setShown(next), 160);
        setMode(next);
        return;
      }
      // quay về màn hình đầu
      Keyboard.dismiss();
      Animated.sequence([
        Animated.timing(frame, { toValue: 0, duration: 200, useNativeDriver: true }),
        Animated.parallel([
          ...ORDER.flatMap((k) => [
            Animated.spring(btn[k].x, { toValue: 0, friction: 8, tension: 55, useNativeDriver: true }),
            Animated.spring(btn[k].y, { toValue: 0, friction: 8, tension: 55, useNativeDriver: true }),
            Animated.spring(btn[k].s, { toValue: 1, friction: 8, tension: 55, useNativeDriver: true }),
          ]),
          Animated.timing(decor, { toValue: 1, duration: 400, delay: 150, useNativeDriver: true }),
        ]),
      ]).start(() => setShown(null));
      setMode(null);
    },
    [W, mode, target, btn, frame, decor, idleCx], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // Màn hình đổi kích thước khi đang ở đáy (xoay màn hình...) -> đặt lại vị trí nút
  useEffect(() => {
    if (!mode || !W) return;
    ORDER.forEach((k) => {
      const t = target(k, mode);
      btn[k].x.setValue(t.x);
      btn[k].y.setValue(t.y);
      btn[k].s.setValue(t.s);
    });
  }, [W, H]); // eslint-disable-line react-hooks/exhaustive-deps

  // ký hiệu trang trí, vị trí cố định theo kích thước vùng nút
  const glyphs = useMemo(() => {
    if (!W || !H) return [];
    const out = [];
    ORDER.forEach((k, side) => {
      const m = MODES[k];
      const cx = side === 0 ? GAP + bw / 2 : W - GAP - bw / 2;
      m.glyphs.forEach((ch, i) => {
        const ang = (i / m.glyphs.length) * Math.PI * 2 + side;
        const rx = bw / 2 + 10 + (i % 3) * 8;
        const ry = BTN_H / 2 + 34 + (i % 2) * 18;
        out.push({
          key: `${k}${i}`,
          ch,
          x: Math.max(4, Math.min(W - 24, cx + Math.cos(ang) * rx - 8)),
          y: H / 2 + Math.sin(ang) * ry - 12,
          size: 14 + ((i * 7) % 4) * 4,
          delay: (i * 330) % 1800,
          color: m.grad[i % 2],
        });
      });
    });
    return out;
  }, [W, H, bw]);

  const frameStyle = {
    opacity: frame,
    transform: [
      { scale: frame.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) },
      { translateY: frame.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) },
    ],
  };

  return (
    <View style={[styles.flex, { paddingBottom: bottomPad }]}>
      <View style={styles.header}>
        <Text style={[styles.headerTitle, { color: colors.text }]}>Học tập</Text>
        <Text style={[styles.headerSub, { color: colors.textMuted }]}>
          {mode ? MODES[mode].label : "Mỗi ngày một chút, giỏi lên từng ngày ✨"}
        </Text>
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
            <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: decor }]}>
              {glyphs.map((g) => (
                <FloatGlyph key={g.key} {...g} live={active && !mode} />
              ))}
            </Animated.View>

            {ORDER.map((k) => (
              <Animated.View
                key={k}
                style={{
                  position: "absolute",
                  left: idleCx[k] - bw / 2,
                  top: H / 2 - BTN_H / 2,
                  zIndex: mode === k ? 3 : 2,
                  opacity: intro,
                  transform: [
                    { translateX: btn[k].x },
                    { translateY: btn[k].y },
                    { translateY: intro.interpolate({ inputRange: [0, 1], outputRange: [30, 0] }) },
                    { scale: btn[k].s },
                  ],
                }}
              >
                <ModeButton k={k} w={bw} live={active && !mode} onPress={() => go(mode === k ? null : k)} />
              </Animated.View>
            ))}

            {shown && (
              <Animated.View
                pointerEvents={mode ? "auto" : "none"}
                style={[
                  styles.frame,
                  { bottom: dockH + 4, backgroundColor: colors.card, borderColor: tint(MODES[shown].grad[0], 90) },
                  frameStyle,
                ]}
              >
                <LinearGradient
                  colors={[tint(MODES[shown].grad[0], 34), tint(MODES[shown].grad[1], 0)]}
                  style={styles.frameGlow}
                  pointerEvents="none"
                />
                <TouchableOpacity
                  onPress={() => go(null)}
                  hitSlop={10}
                  style={[styles.close, { backgroundColor: colors.primarySoft }]}
                  accessibilityRole="button"
                  accessibilityLabel="Đóng"
                >
                  <Ionicons name="close" size={18} color={colors.text} />
                </TouchableOpacity>
                {shown === "vocab" ? <VocabPanel api={api} colors={colors} /> : <QuizPanel api={api} colors={colors} />}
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
  headerTitle: { fontSize: 28, fontWeight: "800" },
  headerSub: { fontSize: 14, marginTop: 2 },

  modeBtn: {
    flex: 1,
    borderRadius: 28,
    padding: 16,
    justifyContent: "flex-end",
    overflow: "hidden",
    shadowColor: "#000",
    shadowOpacity: 0.18,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  modeIcon: {
    position: "absolute",
    top: 16,
    left: 16,
    width: 56,
    height: 56,
    borderRadius: 18,
    backgroundColor: "rgba(255,255,255,0.22)",
    alignItems: "center",
    justifyContent: "center",
  },
  modeLabel: { color: "#fff", fontSize: 19, fontWeight: "800" },
  modeSub: { color: "rgba(255,255,255,0.85)", fontSize: 12.5, marginTop: 3, fontWeight: "600" },

  frame: {
    position: "absolute",
    top: 4,
    left: GAP,
    right: GAP,
    borderRadius: 26,
    borderWidth: 1.5,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOpacity: 0.12,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 4,
  },
  frameGlow: { position: "absolute", left: 0, right: 0, top: 0, height: 140 },
  close: {
    position: "absolute",
    right: 12,
    top: 12,
    zIndex: 5,
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },

  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 10 },
  bigTitle: { fontSize: 21, fontWeight: "800", textAlign: "center" },
  muted: { fontSize: 14, textAlign: "center", lineHeight: 20 },
  hint: { fontSize: 13, textAlign: "center", marginTop: 14 },
  err: { fontSize: 13.5, marginTop: 10, fontWeight: "600" },
  label: { fontSize: 15, fontWeight: "700", marginTop: 18 },

  pickScroll: { padding: 20, paddingTop: 22, paddingRight: 52, gap: 6 },
  homeScroll: { padding: 20, paddingTop: 56, alignItems: "stretch", gap: 4 },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10, marginRight: -32 },
  chip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 20, borderWidth: 1.5 },
  chipText: { fontSize: 14, fontWeight: "700" },
  input: {
    minHeight: 120,
    maxHeight: 220,
    borderWidth: 1.5,
    borderRadius: 16,
    padding: 12,
    marginTop: 12,
    marginRight: -32,
    fontSize: 15,
    textAlignVertical: "top",
  },

  langBadge: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "center",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    gap: 6,
  },
  langBadgeText: { fontSize: 14, fontWeight: "700" },
  langChange: { fontSize: 13, fontWeight: "800", marginLeft: 6, textDecorationLine: "underline" },
  statRow: { flexDirection: "row", gap: 12, marginTop: 18, marginBottom: 6 },
  stat: { flex: 1, borderRadius: 18, borderWidth: 1, paddingVertical: 16, alignItems: "center" },
  statNum: { fontSize: 30, fontWeight: "800" },
  statLabel: { fontSize: 13, marginTop: 2 },

  primaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 14,
    paddingHorizontal: 22,
    borderRadius: 16,
    marginTop: 14,
  },
  primaryBtnText: { color: "#fff", fontSize: 16, fontWeight: "800" },
  ghostBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 16,
    borderWidth: 1.5,
    marginTop: 12,
  },
  ghostBtnText: { fontSize: 15, fontWeight: "800" },
  rowBtns: { flexDirection: "row", gap: 12, alignItems: "center" },

  playScroll: { padding: 18, paddingTop: 54, paddingBottom: 24 },
  progressRow: { position: "absolute", left: 18, right: 56, top: 26, flexDirection: "row", gap: 4 },
  progressSeg: { flex: 1, height: 5, borderRadius: 3 },
  roundTag: { fontSize: 12.5, fontWeight: "800", textAlign: "center", marginBottom: 6 },
  wordBox: { alignItems: "center", paddingVertical: 14 },
  kindTag: { fontSize: 12, fontWeight: "800", letterSpacing: 1.2, marginBottom: 6 },
  word: { fontSize: 38, fontWeight: "800", textAlign: "center" },
  phonetic: { fontSize: 16, marginTop: 4, marginBottom: 8 },
  qBox: { paddingVertical: 10 },
  qText: { fontSize: 18, fontWeight: "700", lineHeight: 26 },

  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", marginTop: 12, rowGap: 10 },
  tileWrap: { width: "48.5%" },
  tile: { minHeight: 84, borderRadius: 18, borderWidth: 1.5, padding: 12, justifyContent: "center" },
  tileBadge: { width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center", marginBottom: 6 },
  tileLetter: { fontSize: 13, fontWeight: "800" },
  tileText: { fontSize: 15, fontWeight: "600", lineHeight: 20 },

  feedback: { flexDirection: "row", borderRadius: 16, padding: 12, marginTop: 14 },
  feedbackTitle: { fontSize: 14.5, fontWeight: "800" },
  feedbackText: { fontSize: 14, marginTop: 3, lineHeight: 20 },

  scoreRing: { width: 110, height: 110, borderRadius: 55, borderWidth: 6, alignItems: "center", justifyContent: "center" },
  scoreNum: { fontSize: 30, fontWeight: "800" },
});
