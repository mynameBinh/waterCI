// =============================================================================
// CoupleDiary — "Nhật ký" của cặp đôi: dòng thời gian theo NGÀY, cuộn xuống tải thêm ngày cũ.
//   useDiary(api, enabled, cacheKey): tải trang đầu (có cache trên máy), tải thêm, thêm / sửa / xoá ghi chú.
//   DiaryTab: GIAO DIỆN BẢN CŨ (thẻ theo ngày + bong bóng chat + avatar nhỏ cạnh mỗi dòng).
// Vẫn nhận các prop mới (partnerAccent, answerBusy, bottomInset) để CoupleSheet không phải sửa gì.
// =============================================================================
import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Haptics from "expo-haptics";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { Alert, Animated, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Avatar } from "../Avatar";
import { Btn, Input } from "../shared/FormControls";

const PAGE = 14; // số ngày mỗi trang khi cuộn tải thêm (server giới hạn 31)
const FIRST_PAGE = 7; // trang ĐẦU nhỏ hơn -> server trả nhanh hơn; thiếu thì tự tải thêm cho đầy khung
const CACHE_KEY = (k) => `couple_diary:${k}`;
const MAX_NOTE = 800;
const buzz = (kind = "light") => {
  try {
    if (kind === "ok")
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    else Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  } catch {
    /* thiết bị không hỗ trợ rung: bỏ qua */
  }
};

// Trang mới nhất thay thế các ngày trùng; các trang cũ đã tải (cũ hơn trang đầu) được giữ lại.
function mergeFirstPage(prev, page) {
  const oldestNew = page.days.length
    ? page.days[page.days.length - 1].day
    : null;
  const kept = oldestNew ? prev.days.filter((d) => d.day < oldestNew) : [];
  const deeper = kept.length > 0; // đã cuộn xuống sâu hơn trang đầu: giữ con trỏ cũ
  return {
    days: [...page.days, ...kept],
    hasMore: deeper ? prev.hasMore : page.has_more,
    nextBefore: deeper ? prev.nextBefore : page.next_before,
  };
}

// cacheKey (vd. tên đăng nhập): có thì trang đầu được nhớ trên máy -> mở nhật ký là có dữ liệu NGAY, bản mới tải ngầm rồi thay vào.
export function useDiary(api, enabled = true, cacheKey = "") {
  const [state, setState] = useState({
    days: [],
    hasMore: false,
    nextBefore: null,
  });
  const [loaded, setLoaded] = useState(false); // đã có ít nhất một lần tải thành công
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const mounted = useRef(true);
  const moreLock = useRef(false);
  const loadSeq = useRef(0); // chỉ kết quả của lần tải MỚI NHẤT được ghi (bản cũ về trễ không đè bản mới)
  const gotFresh = useRef(false); // đã có dữ liệu từ server -> bỏ qua bản nhớ trên máy nếu nó đọc xong chậm hơn

  // bản nhớ trên máy: hiện tức thì trong lúc chờ server
  useEffect(() => {
    if (!cacheKey) return;
    AsyncStorage.getItem(CACHE_KEY(cacheKey))
      .then((v) => {
        if (!v || !mounted.current || gotFresh.current) return;
        const cached = JSON.parse(v);
        if (!Array.isArray(cached?.days)) return;
        setState((prev) =>
          prev.days.length
            ? prev
            : {
                days: cached.days,
                hasMore: !!cached.has_more,
                nextBefore: cached.next_before || null,
              },
        );
        setLoaded(true);
      })
      .catch(() => {});
  }, [cacheKey]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const load = useCallback(
    async (showLoading = true) => {
      if (!enabled) return;
      const mine = (loadSeq.current += 1);
      if (showLoading) setLoading(true);
      try {
        const page = await api(`/api/couple/diary?limit=${FIRST_PAGE}`);
        if (!mounted.current || mine !== loadSeq.current) return;
        if (!Array.isArray(page?.days))
          throw new Error("server chưa hỗ trợ nhật ký theo ngày");
        gotFresh.current = true;
        setState((prev) => mergeFirstPage(prev, page));
        setLoaded(true);
        setFailed(false);
        if (cacheKey)
          AsyncStorage.setItem(
            CACHE_KEY(cacheKey),
            JSON.stringify({
              days: page.days,
              has_more: page.has_more,
              next_before: page.next_before,
            }),
          ).catch(() => {});
      } catch {
        if (mounted.current && mine === loadSeq.current) setFailed(true); // giữ nguyên dữ liệu cũ
      } finally {
        if (showLoading && mounted.current && mine === loadSeq.current)
          setLoading(false);
      }
    },
    [api, enabled, cacheKey],
  );

  useEffect(() => {
    const task = setTimeout(() => load(false), 0);
    return () => clearTimeout(task);
  }, [load]);

  const loadMore = useCallback(async () => {
    const { hasMore, nextBefore } = state;
    if (!enabled || !hasMore || !nextBefore || moreLock.current) return;
    moreLock.current = true;
    setLoadingMore(true);
    try {
      const page = await api(
        `/api/couple/diary?limit=${PAGE}&before=${encodeURIComponent(nextBefore)}`,
      );
      if (!mounted.current) return;
      if (!Array.isArray(page?.days))
        throw new Error("server chưa hỗ trợ nhật ký theo ngày");
      setState((prev) => {
        const have = new Set(prev.days.map((d) => d.day));
        return {
          days: [...prev.days, ...page.days.filter((d) => !have.has(d.day))],
          hasMore: page.has_more,
          nextBefore: page.next_before,
        };
      });
      setFailed(false);
    } catch {
      if (mounted.current) setFailed(true);
    } finally {
      moreLock.current = false;
      if (mounted.current) setLoadingMore(false);
    }
  }, [api, enabled, state]);

  // Chạy một hành động rồi tải lại trang đầu; trả về true nếu thành công
  const act = useCallback(
    async (fn) => {
      setBusy(true);
      setErr("");
      try {
        await fn();
        await load();
        buzz("ok");
        return true;
      } catch (e) {
        if (mounted.current) setErr(e.message);
        return false;
      } finally {
        if (mounted.current) setBusy(false);
      }
    },
    [load],
  );

  const addNote = useCallback(
    (text) =>
      act(() =>
        api("/api/couple/diary", {
          method: "POST",
          body: JSON.stringify({ text }),
        }),
      ),
    [act, api],
  );
  const editNote = useCallback(
    (id, text) =>
      act(() =>
        api(`/api/couple/diary/${id}`, {
          method: "PATCH",
          body: JSON.stringify({ text }),
        }),
      ),
    [act, api],
  );
  const removeNote = useCallback(
    (id) => act(() => api(`/api/couple/diary/${id}`, { method: "DELETE" })),
    [act, api],
  );

  return {
    ...state,
    loaded,
    loading,
    loadingMore,
    failed,
    busy,
    err,
    clearErr: () => setErr(""),
    reload: load,
    loadMore,
    addNote,
    editNote,
    removeNote,
  };
}

// ── khung xương khi tải lần đầu ──
export const Skeleton = ({ colors }) => {
  const op = useRef(new Animated.Value(0.45)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(op, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(op, { toValue: 0.45, duration: 700, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [op]);
  const bar = (w, h = 12) => <View style={{ width: w, height: h, borderRadius: 6, backgroundColor: colors.border, marginBottom: 8 }} />;
  return (
    <Animated.View style={{ opacity: op }} accessibilityLabel="Đang tải nhật ký">
      {[0, 1].map((i) => (
        <View key={i} style={[styles.day, { backgroundColor: colors.background }]}>
          {bar(70, 14)}
          {bar("90%")}
          {bar("60%")}
        </View>
      ))}
    </Animated.View>
  );
};

// ── một dòng: avatar nhỏ + tên + nội dung ──
const Line = ({ colors, who, avatar, children }) => (
  <View style={styles.line}>
    <Avatar name={who} size={26} ringColor={colors.primaryBorder} {...avatar} />
    <View style={styles.lineBody}>
      <Text style={[styles.who, { color: colors.textMuted }]} numberOfLines={1}>
        {who}
      </Text>
      <View style={[styles.bubble, { backgroundColor: colors.card }]}>{children ?? null}</View>
    </View>
  </View>
);

const NoteLine = ({ colors, note, avatar, busy, onEdit, onRemove }) => {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(note.text);
  const startEdit = () => {
    setText(note.text);
    setEditing(true);
  };
  const save = async () => {
    if (await onEdit(note.id, text.trim())) setEditing(false);
  };
  const confirmRemove = () =>
    Alert.alert("Xoá ghi chú này?", "Ghi chú sẽ biến mất khỏi nhật ký của cả hai.", [
      { text: "Giữ lại", style: "cancel" },
      { text: "Xoá", style: "destructive", onPress: () => onRemove(note.id) },
    ]);

  return (
    <Line colors={colors} who={note.mine ? "Bạn" : note.author} avatar={avatar}>
      {editing ? (
        <View>
          <Input colors={colors} value={text} onChangeText={setText} multiline maxLength={MAX_NOTE} style={styles.noteInput}
            accessibilityLabel="Sửa ghi chú" />
          <View style={styles.editBtns}>
            <Btn colors={colors} ghost label="Huỷ" onPress={() => setEditing(false)} style={styles.smallBtn} />
            <Btn colors={colors} label="Lưu" onPress={save} busy={busy} disabled={!text.trim() || text.trim() === note.text}
              style={styles.smallBtn} />
          </View>
        </View>
      ) : (
        <View style={styles.noteRow}>
          <Text style={[styles.text, { color: colors.text, flex: 1 }]}>{note.text}</Text>
          {note.mine && (
            <View style={styles.noteActions}>
              <TouchableOpacity onPress={startEdit} hitSlop={8} accessibilityRole="button" accessibilityLabel="Sửa ghi chú">
                <Ionicons name="create-outline" size={16} color={colors.textMuted} />
              </TouchableOpacity>
              <TouchableOpacity onPress={confirmRemove} hitSlop={8} accessibilityRole="button" accessibilityLabel="Xoá ghi chú"
                style={{ marginLeft: 12 }}>
                <Ionicons name="trash-outline" size={16} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
          )}
        </View>
      )}
    </Line>
  );
};

const Composer = ({ colors, busy, onAdd }) => {
  const [text, setText] = useState("");
  const send = async () => {
    if (await onAdd(text.trim())) setText("");
  };
  return (
    <View style={styles.composer}>
      <View style={styles.formRow}>
        <Input colors={colors} value={text} onChangeText={setText} multiline maxLength={MAX_NOTE}
          placeholder="Viết một ghi chú nhỏ cho hôm nay…" style={{ flex: 1, maxHeight: 90, backgroundColor: colors.card }}
          accessibilityLabel="Ghi chú hôm nay" />
        <Btn colors={colors} label="Lưu" onPress={send} busy={busy} disabled={!text.trim()} />
      </View>
      {text.length > 700 && (
        <Text style={[styles.counter, { color: colors.textMuted }]}>
          {text.length}/{MAX_NOTE}
        </Text>
      )}
    </View>
  );
};

// Ô trả lời câu hỏi hôm nay (người kia chỉ thấy sau khi mình trả lời — server quyết định)
const AnswerBox = ({ colors, busy, onAnswer, err }) => {
  const [text, setText] = useState("");
  const send = async () => {
    if (await onAnswer(text.trim())) setText("");
  };
  return (
    <View style={styles.composer}>
      <View style={styles.formRow}>
        <Input colors={colors} value={text} onChangeText={setText} multiline maxLength={MAX_NOTE}
          placeholder="Viết câu trả lời của bạn…" style={{ flex: 1, maxHeight: 100, backgroundColor: colors.card }}
          accessibilityLabel="Trả lời câu hỏi hôm nay" />
        <Btn colors={colors} label="Gửi" onPress={send} busy={busy} disabled={!text.trim()} />
      </View>
      <Text style={[styles.counter, { color: colors.textMuted, textAlign: "left" }]}>
        Bạn ấy sẽ xem được câu trả lời của bạn sau khi cũng trả lời.
      </Text>
      {!!err && <Text style={[styles.text, { color: "#d64545", marginTop: 6 }]}>{err}</Text>}
    </View>
  );
};

const DayCard = memo(function DayCard({ colors, day, avatars, partnerName, busy, answerBusy, onAdd, onEdit, onRemove, onAnswer, answerErr }) {
  const myAv = { uri: avatars.myUri, source: avatars.myUri ? null : avatars.mySource };
  const pAv = { source: avatars.partnerSource };
  const hasMyNote = day.notes.some((n) => n.mine);
  const empty = !day.my_answer && !day.partner_answer && !day.partner_answered && !day.notes.length;

  // Ngày cũ không có gì: thu gọn một dòng
  if (!day.is_today && empty) {
    return (
      <View style={[styles.dayMini, { backgroundColor: colors.background }]}>
        <Text style={[styles.miniLabel, { color: colors.textMuted }]}>{day.label}</Text>
        <Text style={[styles.miniText, { color: colors.textMuted }]} numberOfLines={1}>Chưa có gì được ghi lại</Text>
      </View>
    );
  }

  let partnerLine = null;
  if (day.partner_answer) {
    partnerLine = <Text style={[styles.text, { color: colors.text }]}>{day.partner_answer}</Text>;
  } else if (day.is_today && day.partner_answered) {
    partnerLine = (
      <Text style={[styles.text, { color: colors.textMuted }]}>Bạn ấy đã trả lời rồi. Bạn trả lời nữa là hai bạn cùng xem được nhé.</Text>
    );
  } else if (day.is_today) {
    partnerLine = <Text style={[styles.text, { color: colors.textMuted }]}>Bạn ấy chưa trả lời.</Text>;
  }

  return (
    <View style={[styles.day, { backgroundColor: day.is_today ? colors.primarySoft : colors.background },
      day.is_today && { borderWidth: 1.5, borderColor: colors.primaryBorder }]}>
      <View style={styles.dayHead}>
        <Text style={[styles.dayLabel, { color: day.is_today ? colors.primaryText : colors.text }]}>{day.label}</Text>
        {day.is_today && (
          <View style={[styles.pill, { backgroundColor: colors.primary }]}>
            <Text style={styles.pillText}>Câu hỏi hôm nay</Text>
          </View>
        )}
      </View>
      <Text style={[day.is_today ? styles.questionToday : styles.question, { color: day.is_today ? colors.text : colors.textMuted }]}>
        {day.question}
      </Text>

      {day.is_today && !day.my_answer ? (
        <AnswerBox colors={colors} busy={busy || answerBusy} onAnswer={onAnswer} err={answerErr} />
      ) : (
        !!day.my_answer && (
          <Line colors={colors} who="Bạn" avatar={myAv}>
            <Text style={[styles.text, { color: colors.text }]}>{day.my_answer}</Text>
          </Line>
        )
      )}
      {!!partnerLine && (
        <Line colors={colors} who={partnerName} avatar={pAv}>
          {partnerLine}
        </Line>
      )}

      {day.notes.map((n) => (
        <NoteLine key={n.id} colors={colors} note={n} avatar={n.mine ? myAv : pAv} busy={busy} onEdit={onEdit} onRemove={onRemove} />
      ))}
      {day.is_today && !hasMyNote && <Composer colors={colors} busy={busy} onAdd={onAdd} />}
    </View>
  );
});

export const DiaryTab = ({ colors, diary, avatars = {}, partnerName, refreshControl, todayInfo, onAnswer, answerBusy = false, answerErr, bottomInset = 0 }) => {
  const view = useRef(0);
  const content = useRef(0);
  const { days: loadedDays, loaded, failed, hasMore, loadingMore, busy, err, reload, loadMore, addNote, editNote, removeNote } = diary;
  // Server chưa trả ngày hôm nay (nhật ký trống) nhưng đã có câu hỏi: dựng thẻ "hôm nay" từ trạng thái cặp đôi
  const days =
    todayInfo?.question && !loadedDays.some((d) => d.is_today)
      ? [{ day: "today", label: "Hôm nay", is_today: true, question: todayInfo.question, my_answer: todayInfo.my_answer || null,
          partner_answered: !!todayInfo.partner_answer, partner_answer: todayInfo.partner_answer || null, notes: [] }, ...loadedDays]
      : loadedDays;

  // Nội dung chưa đủ dài để cuộn mà vẫn còn ngày cũ -> tải thêm cho đầy khung
  const fill = useCallback(() => {
    if (hasMore && !loadingMore && view.current > 0 && content.current < view.current + 60) loadMore();
  }, [hasMore, loadingMore, loadMore]);
  useEffect(fill, [fill, days.length]);

  if (!loaded) {
    return failed ? (
      <ScrollView refreshControl={refreshControl} keyboardShouldPersistTaps="handled">
        <Text style={[styles.text, { color: colors.textMuted }]}>Chưa tải được nhật ký. Kiểm tra kết nối rồi thử lại nhé.</Text>
        <Btn colors={colors} ghost label="Thử lại" onPress={reload} style={styles.fullBtn} />
      </ScrollView>
    ) : (
      <ScrollView refreshControl={refreshControl}>
        <Skeleton colors={colors} />
      </ScrollView>
    );
  }

  return (
    <View style={styles.flex}>
      {failed && (
        <TouchableOpacity onPress={reload} style={[styles.banner, { backgroundColor: colors.primarySoft }]} accessibilityRole="button"
          accessibilityLabel="Thử tải lại nhật ký">
          <Text style={[styles.text, { color: colors.primaryText, flex: 1 }]}>Chưa cập nhật được, đang hiện dữ liệu đã có.</Text>
          <Text style={[styles.link, { color: colors.primaryText }]}>Thử lại</Text>
        </TouchableOpacity>
      )}
      <ScrollView
        style={styles.flex}
        contentContainerStyle={{ paddingBottom: bottomInset + 16 }}
        refreshControl={refreshControl}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={120}
        onLayout={(e) => {
          view.current = e.nativeEvent.layout.height;
          fill();
        }}
        onContentSizeChange={(_w, h) => {
          content.current = h;
          fill();
        }}
        onScroll={(e) => {
          const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
          if (contentOffset.y + layoutMeasurement.height > contentSize.height - 160) loadMore();
        }}
      >
        {days.map((d) => (
          <DayCard key={d.day} colors={colors} day={d} avatars={avatars} partnerName={partnerName} busy={busy} answerBusy={answerBusy}
            onAdd={addNote} onEdit={editNote} onRemove={removeNote} onAnswer={onAnswer} answerErr={answerErr} />
        ))}
        {loadingMore && <Skeleton colors={colors} />}
        {!hasMore && !loadingMore && (
          <Text style={[styles.end, { color: colors.textMuted }]}>
            {days.length <= 1 ? "Nhật ký của hai bạn sẽ dày lên theo từng ngày." : "Đó là toàn bộ nhật ký của hai bạn."}
          </Text>
        )}
      </ScrollView>
      {!!err && <Text style={[styles.text, { color: "#d64545", marginTop: 8 }]}>{err}</Text>}
    </View>
  );
};

const styles = StyleSheet.create({
  flex: { flex: 1 },
  day: { borderRadius: 14, padding: 14, marginBottom: 10 },
  dayHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  pill: { borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2 },
  pillText: { color: "#ffffff", fontSize: 11, fontWeight: "800" },
  dayMini: { borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, marginBottom: 8, flexDirection: "row", alignItems: "center", gap: 10 },
  miniLabel: { fontSize: 12.5, fontWeight: "800" },
  miniText: { flex: 1, fontSize: 12.5 },
  bubble: { borderRadius: 12, paddingHorizontal: 10, paddingVertical: 8 },
  questionToday: { fontSize: 15, lineHeight: 21, fontWeight: "700", marginTop: 4, marginBottom: 4 },
  dayLabel: { fontSize: 14.5, fontWeight: "800" },
  question: { fontSize: 12.5, lineHeight: 18, marginTop: 2, marginBottom: 6 },
  line: { flexDirection: "row", gap: 8, marginTop: 10, alignItems: "flex-start" },
  lineBody: { flex: 1 },
  who: { fontSize: 11.5, fontWeight: "700", marginBottom: 1 },
  text: { fontSize: 13.5, lineHeight: 19 },
  noteRow: { flexDirection: "row", alignItems: "flex-start" },
  noteActions: { flexDirection: "row", marginLeft: 8, paddingTop: 2 },
  noteInput: { maxHeight: 110 },
  editBtns: { flexDirection: "row", justifyContent: "flex-end", gap: 8, marginTop: 8 },
  smallBtn: { minWidth: 64, height: 34 },
  composer: { marginTop: 12 },
  formRow: { flexDirection: "row", gap: 8, alignItems: "flex-end" },
  counter: { fontSize: 11.5, textAlign: "right", marginTop: 4 },
  banner: { flexDirection: "row", alignItems: "center", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, marginBottom: 8 },
  link: { fontSize: 12.5, fontWeight: "700" },
  fullBtn: { width: "100%", marginTop: 12 },
  end: { fontSize: 12.5, textAlign: "center", paddingVertical: 14 },
});