// Khung Học từ vựng: sổ từ, học bộ hôm nay, học thêm, ôn tập, sổ từ đã thuộc
import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { File as ExpoFile } from "expo-file-system";
import * as Haptics from "expo-haptics";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  FlatList,
  Pressable,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";

import { FlashcardReview } from "./FlashcardReview";
import { SetupWizard } from "./SetupWizard";
import { styles } from "./styles";
import { HILITE, PAPER_INK, PAPER_MUTED, PEN_RED, tint, useAccent } from "./theme";
import {
  BackLink,
  GlyphHints,
  InfoRow,
  LineBtn,
  Paper,
  PracticeRunner,
  PrimaryBtn,
  SpeakBtn,
} from "./ui";
import {
  fixAnswer,
  fmtOrigin,
  GLYPH_LANGS,
  glyphsOf,
  levelText,
  localDay,
  meaningHint,
  NET_ERR,
  originLabel,
  autoSpeakReady,
  speak,
  stopSpeak,
  tap,
  useAutoSpeak,
  usePendingSync,
  useReduceMotion,
} from "./utils";
import { SkeletonList } from "../../components/shared/Skeleton";

const PREFETCH = new Map(); // bộ từ hôm nay đã tải sẵn: key -> { promise, at } (lấy ra là xoá: tiến độ đổi sau mỗi phiên)
const PREFETCH_TTL = 10 * 60 * 1000;
const TODAY_POLL_MS = 2500; // bộ từ đang ra ở server: mấy giây hỏi lại một lần
const TODAY_WAIT_MS = 4 * 60 * 1000; // chờ tối đa chừng này rồi báo lỗi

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
/* ───────────────────────── Sổ từ đã thuộc: tìm, xem lại, nghe ───────────────────────── */
const LEARNED_PAGE = 40;
function LearnedList({ api, lang, cat, total, colors, onBack }) {
  const A = useAccent();
  const [q, setQ] = useState("");
  const [items, setItems] = useState([]);
  const [count, setCount] = useState(total || 0);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState(null);
  const reqId = useRef(0);
  const fetchPage = useCallback(
    async (query, offset) => {
      const id = ++reqId.current;
      setLoading(true);
      setErr("");
      try {
        const d = await api(
          `/api/study/vocab/learned?language=${encodeURIComponent(lang)}&q=${encodeURIComponent(query)}&offset=${offset}&limit=${LEARNED_PAGE}`,
        );
        if (id !== reqId.current) return; // đã gõ tìm khác
        setCount(d.total);
        setItems((old) => (offset ? [...old, ...d.words] : d.words));
      } catch (e) {
        if (id === reqId.current) setErr(e.message);
      } finally {
        if (id === reqId.current) setLoading(false);
      }
    },
    [api, lang],
  );
  useEffect(() => {
    const t = setTimeout(() => fetchPage(q.trim(), 0), q ? 300 : 0); // gõ xong mới tìm
    return () => clearTimeout(t);
  }, [q, fetchPage]);
  const more = () => !loading && items.length < count && fetchPage(q.trim(), items.length);
  const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString("vi-VN") : "");

  return (
    <View style={styles.flex}>
      <BackLink label="Sổ từ" onPress={onBack} colors={colors} />
      <Text style={[styles.h1, { color: colors.text }]}>
        {cat?.flag} {cat?.name}, đã thuộc {count} từ
      </Text>
      <View style={[styles.learnedSearch, { borderColor: colors.border, backgroundColor: colors.card }]}>
        <Ionicons name="search" size={16} color={colors.textMuted} />
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder="Tìm từ, nghĩa hoặc phiên âm"
          placeholderTextColor={colors.textMuted}
          style={[styles.learnedInput, { color: colors.text }]}
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
        />
        {!!q && (
          <TouchableOpacity onPress={() => setQ("")} hitSlop={10} accessibilityLabel="Xoá ô tìm">
            <Ionicons name="close-circle" size={16} color={colors.textMuted} />
          </TouchableOpacity>
        )}
      </View>
      {!!err && <Text style={[styles.err, { color: PEN_RED }]}>{err}</Text>}
      <FlatList
        data={items}
        keyExtractor={(w) => String(w.id)}
        onEndReached={more}
        onEndReachedThreshold={0.4}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.learnedListPad}
        ListEmptyComponent={
          loading ? null : (
            <Text style={[styles.body, { color: colors.textMuted, textAlign: "center", marginTop: 24 }]}>
              {q ? "Không có từ nào khớp." : "Chưa có từ nào."}
            </Text>
          )
        }
        ListFooterComponent={loading ? <SkeletonList rows={2} label="Đang tải từ vựng" /> : null}
        renderItem={({ item: w }) => {
          const on = open === w.id;
          return (
            <Pressable
              onPress={() => setOpen(on ? null : w.id)}
              style={[styles.learnedRow, { borderColor: colors.border, backgroundColor: on ? colors.card : "transparent" }]}
              accessibilityRole="button"
              accessibilityLabel={`${w.word}, ${w.meaning}`}
            >
              <View style={styles.learnedTop}>
                <View style={styles.flex}>
                  <Text style={[styles.learnedWord, { color: colors.text }]}>{w.word}</Text>
                  {!!w.phonetic && <Text style={[styles.learnedPhon, { color: colors.textMuted }]}>{w.phonetic}</Text>}
                </View>
                <SpeakBtn text={w.word} lang={lang} color={A.vocab} size={20} />
              </View>
              <Text style={[styles.learnedMeaning, { color: colors.text }]} numberOfLines={on ? undefined : 1}>
                {w.meaning}
              </Text>
              {on && (
                <View style={styles.learnedMore}>
                  {!!w.origin && (
                    <InfoRow label={originLabel(lang)} color={colors.text} labelColor={colors.textMuted}>
                      {fmtOrigin(lang, w.origin)}
                    </InfoRow>
                  )}
                  {!!w.memo && (
                    <InfoRow label="Cách nhớ" color={colors.text} labelColor={colors.textMuted}>
                      {w.memo}
                    </InfoRow>
                  )}
                  {GLYPH_LANGS.includes(lang) && glyphsOf(w).length > 0 && (
                    <GlyphHints glyphs={glyphsOf(w)} colors={colors} accent={A.vocab} />
                  )}
                  {!!w.example && (
                    <View style={[styles.example, { borderColor: colors.border }]}>
                      <View style={styles.exampleHead}>
                        <Text style={[styles.exampleText, styles.flex, { color: colors.text }]}>{w.example}</Text>
                        <SpeakBtn text={w.example} lang={lang} color={colors.textMuted} size={16} label="Nghe câu ví dụ" />
                      </View>
                      {!!w.example_phonetic && (
                        <Text style={[styles.exampleRead, { color: colors.textMuted }]}>{w.example_phonetic}</Text>
                      )}
                      {!!w.example_vi && <Text style={[styles.exampleVi, { color: colors.textMuted }]}>{w.example_vi}</Text>}
                    </View>
                  )}
                  <Text style={[styles.learnedDate, { color: colors.textMuted }]}>
                    Thuộc ngày {fmtDate(w.learned_at)}, ôn {w.reviews} lần, lần ôn tới {fmtDate(w.next_review_at)}
                  </Text>
                </View>
              )}
            </Pressable>
          );
        }}
      />
    </View>
  );
}

function VocabPanel({ api, colors, onLanguages, initialData, cacheKey, owner, day, tick }) {
  const A = useAccent();
  const reduceMotion = useReduceMotion();
  // Có sẵn danh sách ngôn ngữ (tab đã tải ở màn hình đầu) -> hiện ngay, cập nhật ngầm, không chờ vòng quay.
  const hasInit = !!initialData?.catalog;
  const [view, setView] = useState(hasInit ? (initialData.languages.length ? "home" : "setup") : "loading"); // loading | error | home | setup | fetching | play
  const [data, setData] = useState(hasInit ? initialData : null);
  const [setup, setSetup] = useState(hasInit && !initialData.languages.length ? { initial: null } : null); // { initial } | null
  const busy = useRef(false);
  const [session, setSession] = useState(null);
  const sessionRef = useRef(null);
  const [autoSpeak, setAutoSpeak] = useAutoSpeak(); // tự đọc từ mới: bật / tắt ở đầu phiên học
  sessionRef.current = session;
  const scoreRef = useRef(null);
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
  const { send, flush } = usePendingSync(api, owner);
  useEffect(() => {
    // gửi nốt câu trả lời kẹt lần trước (mất mạng) rồi mới tải tiến độ cho đúng
    flush()
      .catch(() => 0)
      .then(() => load(hasInit))
      .then((d) => restore(d))
      .catch(() => {})
      .finally(() => {
        restored.current = true;
      });
  }, [load]); // eslint-disable-line react-hooks/exhaustive-deps
  // Sang ngày mới / mở lại app: tải lại tiến độ (về 0 khi qua 0 giờ). Đang học dở thì để yên, về sổ từ sẽ tải lại.
  // rời phiên học (Dừng, xong lượt, đóng khung) -> tắt giọng đọc đang dở
  useEffect(() => {
    if (view !== "play") stopSpeak();
  }, [view]);
  useEffect(() => stopSpeak, []);
  const viewRef = useRef(view);
  viewRef.current = view;

  // ── Phiên đang học dở: lưu GỌN trên máy (1 bản / tài khoản, ghi đè), xong hoặc bấm Dừng là xoá.
  //    Đóng khung Học từ vựng / tắt app rồi mở lại -> vào lại đúng câu, đúng thẻ đang làm.
  //    Bộ hôm nay chỉ lưu danh sách từ (nội dung tải lại từ server); học thêm / ôn tập lưu luôn các từ (vài KB).
  const snapKey = `study.vocab.session.v1.${owner || "anon"}`;
  const progRef = useRef(null); // { idx, round, queue, wrongs, right } của phiên luyện
  const cardRef = useRef(0); // thẻ đang xem ở bước lật thẻ
  const restored = useRef(false); // chưa đọc bản lưu thì chưa ghi đè / xoá
  const persist = useCallback(() => {
    if (!restored.current) return;
    const s = sessionRef.current;
    const v = viewRef.current;
    if (!s || s.kind === "cards" || (v !== "play" && v !== "cards")) {
      AsyncStorage.removeItem(snapKey).catch(() => {});
      return;
    }
    const snap = {
      v: 1,
      day: localDay(),
      kind: s.kind,
      lang: s.lang.language,
      sday: s.day || null,
      view: v,
      keys: s.words.map((w) => w.word),
      words: s.kind === "learn" ? null : s.words,
      prog: progRef.current,
      card: cardRef.current,
      score: scoreRef.current,
    };
    AsyncStorage.setItem(snapKey, JSON.stringify(snap)).catch(() => {});
  }, [snapKey]);
  const lastKey = useRef(null);
  useEffect(() => {
    if (session?.key !== lastKey.current) {
      // phiên mới (hoặc vừa mở lại): vị trí bắt đầu theo bản lưu, không thì từ đầu
      lastKey.current = session?.key;
      progRef.current = session?.start || null;
      cardRef.current = session?.card || 0;
    }
    persist();
  }, [session, view, persist]);
  const onProgress = useCallback(
    (st) => {
      progRef.current = { ...(progRef.current || {}), ...st };
      persist();
    },
    [persist],
  );
  const onCardIndex = useCallback(
    (n) => {
      cardRef.current = n;
      persist();
    },
    [persist],
  );
  const restore = async (d) => {
    let snap = null;
    try {
      snap = JSON.parse((await AsyncStorage.getItem(snapKey)) || "null");
    } catch {
      snap = null;
    }
    if (!snap) return;
    const drop = () => AsyncStorage.removeItem(snapKey).catch(() => {});
    const idle = () => ["home", "loading"].includes(viewRef.current); // người dùng đã tự mở việc khác thì thôi
    const lang = d?.languages?.find((l) => l.language === snap.lang);
    if (snap.v !== 1 || snap.day !== localDay() || !lang) return drop();
    if (!idle()) return;
    let words = snap.words;
    let all;
    if (snap.kind === "learn") {
      const t = await takeToday(lang.language);
      if (t.day !== snap.sday) return drop();
      const byWord = new Map(t.words.map((w) => [w.word, fixAnswer(w)]));
      words = snap.keys.map((k) => byWord.get(k));
      if (!words.length || words.some((w) => !w)) return drop();
      all = t.words.map(fixAnswer);
    } else {
      if (!Array.isArray(words) || !words.length) return drop();
      if (snap.kind === "more") all = words;
    }
    if (!idle()) return;
    setPeek(null);
    setScore(snap.score || null);
    setSession({
      kind: snap.kind,
      lang,
      day: snap.sday || undefined,
      words,
      all,
      key: Date.now(),
      start: snap.prog || undefined,
      card: snap.card || 0,
    });
    setView(snap.view === "cards" ? "cards" : "play");
  };
  const seen = useRef({ day, tick });
  useEffect(() => {
    const prev = seen.current;
    seen.current = { day, tick };
    if (prev.day === day && prev.tick === tick) return;
    const newDay = prev.day !== day;
    if (newDay) moreRef.current = null; // lượt học thêm tải sẵn hôm qua
    flush().catch(() => {}); // mở lại app: có mạng thì gửi các câu trả lời đang kẹt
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
          const cards = [...d.words, ...(d.extra_words || [])].map(fixAnswer); // cả từ học thêm hôm nay: 10 + 10 = 20 thẻ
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
        const { word, meaning, phonetic, example, example_vi, example_phonetic, origin, memo, options, answer } = w;
        send("/api/study/vocab/learned", {
          language: session.lang.language,
          ...{ word, meaning, phonetic, example, example_vi, example_phonetic, origin, memo, options, answer },
        }).catch((e) => !NET_ERR.test(String(e?.message)) && sentRef.current.delete(w.word)); // mất mạng: đã cất, sẽ gửi lại
      } else if (session.kind === "learn") {
        if (!correct || w.done) return; // sai -> làm lại cuối phiên; từ đã xong (ôn lại bộ) -> không cần gửi
        send("/api/study/vocab/today/answer", { language: session.lang.language, day: session.day, word: w.word, correct: true })
          .then((r) => patchToday(session.lang.language, { done: r.done, total: r.total, answered: r.answered }))
          .catch(() => {}); // mất mạng: đã cất vào hàng đợi, gửi lại trước khi chốt bộ hôm nay
      } else if (round === 0) {
        send("/api/study/vocab/review/result", { id: w.id, correct }).catch(() => {});
      }
    },
    [send, session],
  );

  const backHome = () => {
    load(true);
    setView("home");
  };

  const [score, setScore] = useState(null); // { right, total } số đúng ngay lần đầu của phiên vừa học
  scoreRef.current = score;
  const [learnedLang, setLearnedLang] = useState(null); // ngôn ngữ đang xem sổ từ đã thuộc
  const onPlayComplete = useCallback((right, total) => {
    setScore({ right, total });
    setView("cards");
  }, []);
  const completeToday = async () => {
    let r;
    const stuck = await flush().catch(() => 1);
    try {
      r = await api("/api/study/vocab/today/complete", {
        method: "POST",
        body: JSON.stringify({ language: session.lang.language, day: session.day }),
      });
    } catch (e) {
      if (!/chưa trả lời đúng/i.test(String(e?.message))) throw e;
      if (stuck) throw new Error("Còn câu trả lời chưa gửi được vì mất mạng. Kiểm tra mạng rồi bấm lại nhé.");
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
      ...(item.learned
        ? [
            {
              text: `Xem sổ từ đã thuộc (${item.learned} từ)`,
              onPress: () => {
                setLearnedLang(item);
                setView("learned");
              },
            },
          ]
        : []),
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
  if (view === "learned" && learnedLang && data) {
    return (
      <LearnedList
        api={api}
        lang={learnedLang.language}
        cat={data.catalog[learnedLang.language]}
        total={learnedLang.learned}
        colors={colors}
        onBack={() => setView("home")}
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
        startIdx={session.kind === "cards" ? 0 : session.card || 0}
        onIndex={onCardIndex}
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
        start={session.start}
        onProgress={onProgress}
        // hiện từ mới là tự đọc (nếu đang bật); nút loa trên thẻ luôn bấm nghe lại được
        onShow={(w) => autoSpeakReady().then((on) => on && speak(w.word, session.lang.language))}
        headerExtra={
          <TouchableOpacity
            onPress={() => {
              tap();
              setAutoSpeak(!autoSpeak);
            }}
            hitSlop={10}
            style={styles.soundToggle}
            accessibilityRole="switch"
            accessibilityState={{ checked: autoSpeak }}
            accessibilityLabel={autoSpeak ? "Tự đọc từ mới đang bật, chạm để tắt" : "Tự đọc từ mới đang tắt, chạm để bật"}
          >
            <Ionicons name={autoSpeak ? "volume-high-outline" : "volume-mute-outline"} size={20} color={autoSpeak ? A.vocab : colors.textMuted} />
          </TouchableOpacity>
        }
        renderPrompt={(w, answered) => (
          <Paper ring style={styles.flashcard}>
            <View style={[styles.flashBody, answered && styles.flashBodyDone]}>
              <Text style={[styles.headword, answered && styles.headwordDone]} adjustsFontSizeToFit numberOfLines={answered ? 1 : 2}>
                {w.word}
              </Text>
              {!!w.phonetic && (answered || peek === w.word) && <Text style={styles.phonetic}>{w.phonetic}</Text>}
              {!answered && <Text style={styles.ask}>Nghĩa của từ này là gì?</Text>}
            </View>
            <SpeakBtn text={w.word} lang={session.lang.language} color={PAPER_MUTED} size={20} style={styles.speakBtn} />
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
                  <View style={styles.exampleHead}>
                    <Text style={[styles.exampleText, styles.flex, { color: colors.text }]}>{w.example}</Text>
                    <SpeakBtn text={w.example} lang={session.lang.language} color={colors.textMuted} size={16} label="Nghe câu ví dụ" />
                  </View>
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

export { VocabPanel };
