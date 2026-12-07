import { Ionicons } from "@expo/vector-icons";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { Animated, Modal, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

// Thẻ trắc nghiệm trong khung chat. Dữ liệu do exportMeta.splitQuiz tách từ khối ":::quiz".
// Props giữ nguyên như bản cũ: { title, questions: [{ q, options, answer, explain }], open, colors }.
//
// Ý tưởng thiết kế
//  - Điểm nhấn duy nhất: huy hiệu chữ cái (A B C D) bên trái mỗi đáp án. Khi chọn, nó "biến hình"
//    thành dấu tick xanh hoặc dấu X đỏ, nên không cần thêm icon phụ và hàng không bị lệch.
//  - Thanh tiến độ chia đoạn: mỗi câu một đoạn, đúng thì xanh, sai thì hồng đỏ, câu đang làm dùng màu chủ đạo.
//  - Sau khi chọn, các đáp án còn lại mờ đi để mắt dồn vào đáp án đúng và lời giải thích.
//  - Giữ khung cố định chiều cao (đo chiều cao lớn nhất) để chuyển câu không bị giật.
//  - Chuyển động chỉ để phản hồi thao tác: nhấn đáp án (co nhẹ), huy hiệu nảy lên, câu mới trượt vào.
//  - Kết quả: vòng điểm + dãy chấm đúng/sai từng câu, rồi "Xem lại" và "Thử lại".
const OK = "#2FA56B";
const BAD = "#E5586A";
const WARN = "#F2A33A";
const LETTERS = ["A", "B", "C", "D"];
const CHEERS = ["Chuẩn rồi!", "Đúng rồi, giỏi quá!", "Chính xác!"];

// Thêm độ trong suốt cho màu hex 6 ký tự (a: 0..255).
const tint = (hex, a) => hex + Math.round(a).toString(16).padStart(2, "0");

// Lấy bộ màu cho một đáp án theo trạng thái.
const optColors = (state, colors) => {
  if (state === "right") return { bg: tint(OK, 24), bd: OK, badge: OK, ink: "#fff" };
  if (state === "wrong") return { bg: tint(BAD, 24), bd: BAD, badge: BAD, ink: "#fff" };
  return { bg: colors.background, bd: colors.border, badge: colors.primarySoft, ink: colors.primary };
};

/* ---------- Đáp án ---------- */
const OptionRow = memo(function OptionRow({ letter, text, state, dim, onPress, disabled, colors }) {
  const c = optColors(state, colors);
  const press = useRef(new Animated.Value(1)).current;
  const pop = useRef(new Animated.Value(1)).current;
  const mounted = useRef(false);

  // Huy hiệu nảy lên khi đổi sang đúng / sai (không chạy lúc mới hiện).
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    if (state === "idle") return;
    pop.setValue(0.5);
    Animated.spring(pop, { toValue: 1, friction: 4, tension: 170, useNativeDriver: true }).start();
  }, [state, pop]);

  const to = (v) => Animated.spring(press, { toValue: v, friction: 7, tension: 220, useNativeDriver: true }).start();

  return (
    <Animated.View style={{ transform: [{ scale: press }], opacity: dim ? 0.5 : 1 }}>
      <Pressable
        disabled={disabled}
        onPress={onPress}
        onPressIn={() => to(0.97)}
        onPressOut={() => to(1)}
        accessibilityRole="button"
        accessibilityLabel={`Đáp án ${letter}: ${text}`}
        accessibilityState={{ disabled: !!disabled }}
        style={[styles.opt, { backgroundColor: c.bg, borderColor: c.bd }]}
      >
        <Animated.View style={[styles.badge, { backgroundColor: c.badge, transform: [{ scale: pop }] }]}>
          {state === "right" ? (
            <Ionicons name="checkmark" size={17} color={c.ink} />
          ) : state === "wrong" ? (
            <Ionicons name="close" size={17} color={c.ink} />
          ) : (
            <Text style={[styles.letter, { color: c.ink }]}>{letter}</Text>
          )}
        </Animated.View>
        <Text style={[styles.optText, { color: colors.text }]}>{text}</Text>
      </Pressable>
    </Animated.View>
  );
});

/* ---------- Thanh tiến độ chia đoạn ---------- */
const Progress = memo(function Progress({ questions, picked, current, colors, style }) {
  return (
    <View style={[styles.progress, style]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {questions.map((q, i) => {
        const s = picked[i];
        let bg = colors.border;
        if (s !== undefined) bg = s === q.answer ? OK : BAD;
        else if (i === current) bg = colors.primary;
        return <View key={i} style={[styles.seg, { backgroundColor: bg }]} />;
      })}
    </View>
  );
});

/* ---------- Khung lời giải thích ---------- */
// tone: "ok" | "bad" | "plain"
const ExplainBox = memo(function ExplainBox({ tone, title, text, colors, style, hidden, icon }) {
  const ink = tone === "ok" ? OK : tone === "bad" ? BAD : colors.primary;
  const bg = tone === "ok" ? tint(OK, 18) : tone === "bad" ? tint(BAD, 18) : colors.primarySoft;
  return (
    <View
      style={[styles.explain, { backgroundColor: bg }, style]}
      accessibilityElementsHidden={hidden}
      importantForAccessibility={hidden ? "no-hide-descendants" : "auto"}
    >
      <Ionicons name={icon || (tone === "ok" ? "happy-outline" : "bulb-outline")} size={19} color={ink} style={{ marginTop: 1 }} />
      <View style={{ flex: 1, marginLeft: 10 }}>
        <Text style={[styles.explainTitle, { color: ink }]}>{title}</Text>
        <Text style={[styles.explainText, { color: colors.text }]}>{text || " "}</Text>
      </View>
    </View>
  );
});

/* ---------- Một câu hỏi trong màn hình toàn màn hình ---------- */
// mode "play": làm trực tiếp. mode "review": chỉ xem kết quả.
const QuestionBlock = memo(function QuestionBlock({ index, q, sel, mode, onPick, colors }) {
  const answered = sel !== undefined;
  const correct = answered && sel === q.answer;
  const review = mode === "review";
  const showExplain = review ? !correct && !!q.explain : answered;
  const settled = review || answered;
  return (
    <View style={[styles.block, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.blockHead}>
        <View style={[styles.numPill, { backgroundColor: colors.primarySoft }]}>
          <Text style={[styles.numText, { color: colors.primary }]}>Câu {index + 1}</Text>
        </View>
        {review && answered && (
          <View style={[styles.verdict, { backgroundColor: tint(correct ? OK : BAD, 24) }]}>
            <Ionicons name={correct ? "checkmark" : "close"} size={13} color={correct ? OK : BAD} />
            <Text style={[styles.verdictText, { color: correct ? OK : BAD }]}>{correct ? "Đúng" : "Sai"}</Text>
          </View>
        )}
        {review && !answered && <Text style={[styles.hint, { color: colors.textMuted, marginTop: 0 }]}>Chưa trả lời</Text>}
      </View>
      <Text style={[styles.q, { color: colors.text }]}>{q.q}</Text>
      {q.options.map((opt, oi) => {
        let state = "idle";
        if (settled) {
          if (oi === q.answer) state = "right";
          else if (oi === sel) state = "wrong";
        }
        return (
          <OptionRow
            key={oi}
            letter={LETTERS[oi]}
            text={opt}
            state={state}
            dim={settled && state === "idle"}
            disabled={settled}
            onPress={() => onPick?.(index, oi)}
            colors={colors}
          />
        );
      })}
      {showExplain && (
        <ExplainBox
          tone={review ? "plain" : correct ? "ok" : "bad"}
          title={review ? "Lý do" : correct ? CHEERS[index % CHEERS.length] : `Chưa đúng, đáp án là ${LETTERS[q.answer]}`}
          text={q.explain}
          colors={colors}
          style={{ marginBottom: 0 }}
        />
      )}
    </View>
  );
});

/* ---------- Toàn màn hình ---------- */
const FullScreen = memo(function FullScreen({ visible, mode, title, questions, picked, open, onPick, onClose, onFinish, colors }) {
  const insets = useSafeAreaInsets();
  const [onlyWrong, setOnlyWrong] = useState(false);
  const total = questions.length;
  const answeredCount = questions.reduce((n, _, i) => n + (picked[i] !== undefined ? 1 : 0), 0);
  const score = questions.reduce((n, q, i) => n + (picked[i] === q.answer ? 1 : 0), 0);
  const review = mode === "review";
  const allDone = !open && total > 0 && answeredCount === total;
  const missCount = total - score;
  const firstTodo = questions.findIndex((_, i) => picked[i] === undefined);
  const list = questions.map((q, i) => ({ q, i })).filter(({ q, i }) => !(review && onlyWrong) || picked[i] !== q.answer);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: insets.top }}>
        <View style={styles.fsHead}>
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={[styles.title, { color: colors.text, fontSize: 16 }]}>
              {review ? `Xem lại: ${title}` : title}
            </Text>
            <Text style={[styles.hint, { color: colors.textMuted, marginTop: 2 }]}>
              {review ? `Đúng ${score}/${total} câu` : `Đã làm ${answeredCount}/${total}${open ? "+" : ""} câu`}
            </Text>
          </View>
          <TouchableOpacity
            onPress={onClose}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Đóng"
            style={[styles.iconBtn, { backgroundColor: colors.primarySoft }]}
          >
            <Ionicons name="close" size={20} color={colors.primary} />
          </TouchableOpacity>
        </View>
        <Progress questions={questions} picked={picked} current={review ? -1 : firstTodo} colors={colors} style={{ marginHorizontal: 16, marginBottom: 10 }} />
        {review && missCount > 0 && (
          <View style={styles.chipRow}>
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => setOnlyWrong((v) => !v)}
              accessibilityRole="button"
              accessibilityState={{ selected: onlyWrong }}
              style={[
                styles.chip,
                { borderColor: onlyWrong ? colors.primary : colors.border, backgroundColor: onlyWrong ? colors.primarySoft : "transparent" },
              ]}
            >
              <Ionicons name={onlyWrong ? "funnel" : "funnel-outline"} size={13} color={onlyWrong ? colors.primary : colors.textMuted} />
              <Text style={[styles.chipText, { color: onlyWrong ? colors.primary : colors.textMuted }]}>Chỉ câu chưa đúng ({missCount})</Text>
            </TouchableOpacity>
          </View>
        )}
        <ScrollView
          contentContainerStyle={{ padding: 14, paddingBottom: insets.bottom + (review ? 24 : 96) }}
          showsVerticalScrollIndicator={false}
        >
          {list.map(({ q, i }) => (
            <QuestionBlock key={i} index={i} q={q} sel={picked[i]} mode={mode} onPick={onPick} colors={colors} />
          ))}
          {open && <Text style={[styles.hint, { color: colors.textMuted, textAlign: "center" }]}>Đang tạo thêm câu hỏi…</Text>}
        </ScrollView>
        {!review && allDone && (
          <View style={[styles.fsFoot, { paddingBottom: insets.bottom + 10, backgroundColor: colors.background, borderTopColor: colors.border }]}>
            <TouchableOpacity activeOpacity={0.85} onPress={onFinish} style={[styles.btn, styles.btnWide, { backgroundColor: colors.primary }]}>
              <Text style={styles.btnText}>Xem kết quả ({score}/{total})</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    </Modal>
  );
});

/* ---------- Thẻ chính ---------- */
const QuizCard = memo(function QuizCard({ title, questions = [], open = false, colors }) {
  const [idx, setIdx] = useState(0);
  const [picked, setPicked] = useState({}); // { [chỉ số câu]: chỉ số đáp án đã chọn }
  const [full, setFull] = useState(null); // null | "play" | "review"
  const enter = useRef(new Animated.Value(1)).current;
  const mounted = useRef(false);
  const total = questions.length;

  // Câu mới trượt nhẹ vào (chỉ chạy khi người dùng bấm "Câu tiếp").
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    enter.setValue(0);
    Animated.timing(enter, { toValue: 1, duration: 230, useNativeDriver: true }).start();
  }, [idx, enter]);

  const pick = useCallback((qi, oi) => setPicked((p) => (p[qi] === undefined ? { ...p, [qi]: oi } : p)), []);
  const retry = useCallback(() => {
    setPicked({});
    setIdx(0);
    setFull(null);
  }, []);
  const finish = useCallback(() => {
    setFull(null);
    setIdx(questions.length);
  }, [questions.length]);

  if (!total) {
    return (
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
        <Text style={[styles.hint, { color: colors.textMuted }]}>{open ? "Đang tạo câu hỏi…" : "Chưa đọc được câu hỏi nào."}</Text>
      </View>
    );
  }

  const score = questions.reduce((n, q, i) => n + (picked[i] === q.answer ? 1 : 0), 0);
  const done = !open && idx >= total;

  const fullView = (
    <FullScreen
      visible={!!full}
      mode={full || "play"}
      title={title}
      questions={questions}
      picked={picked}
      open={open}
      onPick={pick}
      onClose={() => setFull(null)}
      onFinish={finish}
      colors={colors}
    />
  );

  /* --- Kết quả --- */
  if (done) {
    const pct = Math.round((score / total) * 100);
    const ring = pct >= 80 ? OK : pct >= 50 ? WARN : BAD;
    const msg =
      pct >= 80
        ? "Rất tốt! Bạn nắm bài khá chắc rồi."
        : pct >= 50
        ? "Ổn rồi. Xem lại mấy câu sai là chắc hơn nữa."
        : "Chưa chắc lắm. Xem lại rồi thử lại nhé, lần sau sẽ khá hơn.";
    return (
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Text numberOfLines={1} style={[styles.title, { color: colors.text, textAlign: "center" }]}>
          {title}
        </Text>
        <View style={[styles.ring, { borderColor: ring, backgroundColor: tint(ring, 20) }]}>
          <Text style={[styles.score, { color: colors.text }]}>
            {score}/{total}
          </Text>
          <Text style={[styles.hint, { color: colors.textMuted, marginTop: 0 }]}>câu đúng</Text>
        </View>
        <View style={styles.dots} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {questions.map((q, i) => (
            <View key={i} style={[styles.dot, { backgroundColor: picked[i] === q.answer ? OK : BAD }]} />
          ))}
        </View>
        <Text style={[styles.resultMsg, { color: colors.textMuted }]}>{msg}</Text>
        <View style={styles.resultRow}>
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => setFull("review")}
            style={[styles.btnOutline, { borderColor: colors.primary, flex: 1 }]}
            accessibilityRole="button"
          >
            <Ionicons name="eye-outline" size={16} color={colors.primary} />
            <Text style={[styles.btnText, { color: colors.primary }]}>Xem lại</Text>
          </TouchableOpacity>
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={retry}
            style={[styles.btn, { backgroundColor: colors.primary, flex: 1, justifyContent: "center", marginLeft: 10, marginTop: 0 }]}
            accessibilityRole="button"
          >
            <Ionicons name="refresh" size={16} color="#fff" />
            <Text style={styles.btnText}>Thử lại</Text>
          </TouchableOpacity>
        </View>
        {fullView}
      </View>
    );
  }

  /* --- Đang làm --- */
  const qi = Math.min(idx, total - 1);
  const q = questions[qi];
  const sel = picked[qi];
  const answered = sel !== undefined;
  const correct = answered && sel === q.answer;
  const isLast = qi >= total - 1;
  const waitMore = isLast && open;

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.head}>
        <Text numberOfLines={1} style={[styles.title, { color: colors.text, flex: 1 }]}>
          {title}
        </Text>
        <View style={[styles.numPill, { backgroundColor: colors.primarySoft, marginLeft: 8 }]}>
          <Text style={[styles.numText, { color: colors.primary }]}>
            Câu {qi + 1}/{total}
            {open ? "+" : ""}
          </Text>
        </View>
        <TouchableOpacity
          onPress={() => setFull("play")}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Phóng to"
          style={styles.expandBtn}
        >
          <Ionicons name="expand-outline" size={18} color={colors.textMuted} />
        </TouchableOpacity>
      </View>
      <Progress questions={questions} picked={picked} current={qi} colors={colors} style={{ marginBottom: 14 }} />
      <View>
        <Animated.View style={{ opacity: enter, transform: [{ translateX: enter.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }] }}>
          <Text style={[styles.q, { color: colors.text }]}>{q.q}</Text>
          {q.options.map((opt, oi) => {
            const state = answered ? (oi === q.answer ? "right" : oi === sel ? "wrong" : "idle") : "idle";
            return (
              <OptionRow
                key={oi}
                letter={LETTERS[oi]}
                text={opt}
                state={state}
                dim={answered && state === "idle"}
                disabled={answered}
                onPress={() => pick(qi, oi)}
                colors={colors}
              />
            );
          })}
        </Animated.View>
        {/* Chỗ của lời giải thích được chừa sẵn theo đúng nội dung của câu này (ẩn bằng opacity),
            nên chọn đáp án không làm khung dãn ra. Qua câu khác thì chỉ các phần tử của câu đó đổi kích thước. */}
        <ExplainBox
          hidden={!answered}
          tone={!answered ? "plain" : correct ? "ok" : "bad"}
          title={correct || !answered ? CHEERS[qi % CHEERS.length] : `Chưa đúng, đáp án là ${LETTERS[q.answer]}`}
          text={q.explain}
          colors={colors}
          style={{ opacity: answered ? 1 : 0 }}
        />
        <View style={styles.footer}>
          <TouchableOpacity
            activeOpacity={0.8}
            disabled={qi === 0}
            onPress={() => setIdx(qi - 1)}
            accessibilityRole="button"
            accessibilityLabel="Câu trước"
            style={[styles.navBtn, { borderColor: colors.border, opacity: qi === 0 ? 0.35 : 1 }]}
          >
            <Ionicons name="arrow-back" size={16} color={colors.text} />
            <Text style={[styles.navText, { color: colors.text }]}>Câu trước</Text>
          </TouchableOpacity>
          {answered && waitMore ? (
            <Text style={[styles.hint, { color: colors.textMuted, marginTop: 0 }]}>Đang tạo thêm câu hỏi…</Text>
          ) : (
            <TouchableOpacity
              activeOpacity={0.85}
              disabled={!answered}
              onPress={() => setIdx(qi + 1)}
              accessibilityRole="button"
              accessibilityLabel={isLast ? "Xem điểm" : "Câu tiếp"}
              style={[styles.btn, { backgroundColor: colors.primary, marginTop: 0, opacity: answered ? 1 : 0.35 }]}
            >
              <Text style={styles.btnText}>{isLast ? "Xem điểm" : "Câu tiếp"}</Text>
              <Ionicons name="arrow-forward" size={16} color="#fff" />
            </TouchableOpacity>
          )}
        </View>
      </View>
      {fullView}
    </View>
  );
});

export default QuizCard;

const styles = StyleSheet.create({
  // Thẻ
  card: { borderWidth: 1, borderRadius: 20, padding: 16 },
  head: { flexDirection: "row", alignItems: "center", marginBottom: 12 },
  title: { fontSize: 14.5, fontWeight: "800" },
  numPill: { borderRadius: 999, paddingVertical: 4, paddingHorizontal: 10 },
  numText: { fontSize: 12, fontWeight: "800" },
  expandBtn: { width: 30, height: 30, marginLeft: 2, justifyContent: "center", alignItems: "center" },

  // Tiến độ
  progress: { flexDirection: "row", alignItems: "center" },
  seg: { flex: 1, height: 5, borderRadius: 3, marginHorizontal: 2 },

  // Câu hỏi & đáp án
  q: { fontSize: 16, fontWeight: "700", lineHeight: 23, marginBottom: 14 },
  opt: { flexDirection: "row", alignItems: "center", borderWidth: 1.5, borderRadius: 16, paddingVertical: 10, paddingLeft: 10, paddingRight: 14, marginBottom: 9 },
  badge: { width: 30, height: 30, borderRadius: 15, justifyContent: "center", alignItems: "center", marginRight: 12 },
  letter: { fontSize: 14, fontWeight: "800" },
  optText: { flex: 1, fontSize: 14.5, lineHeight: 21 },

  // Giải thích
  explain: { flexDirection: "row", borderRadius: 16, padding: 12, marginTop: 3, marginBottom: 8 },
  explainTitle: { fontSize: 13.5, fontWeight: "800", marginBottom: 2 },
  explainText: { fontSize: 13.5, lineHeight: 20 },

  footer: { height: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  navBtn: { flexDirection: "row", alignItems: "center", borderWidth: 1.5, borderRadius: 999, paddingVertical: 8, paddingHorizontal: 14 },
  navText: { fontSize: 14, fontWeight: "700", marginLeft: 6 },
  hint: { fontSize: 12.5, marginTop: 4 },

  // Nút
  btn: { flexDirection: "row", alignItems: "center", borderRadius: 999, paddingVertical: 10, paddingHorizontal: 18, marginTop: 6 },
  btnWide: { alignSelf: "stretch", justifyContent: "center", paddingVertical: 13 },
  btnOutline: { flexDirection: "row", alignItems: "center", justifyContent: "center", borderWidth: 1.5, borderRadius: 999, paddingVertical: 9, paddingHorizontal: 14 },
  btnText: { color: "#fff", fontSize: 14, fontWeight: "800", marginHorizontal: 6 },

  // Kết quả
  ring: { width: 112, height: 112, borderRadius: 56, borderWidth: 7, alignSelf: "center", justifyContent: "center", alignItems: "center", marginTop: 14, marginBottom: 14 },
  score: { fontSize: 28, fontWeight: "900" },
  dots: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", marginBottom: 10 },
  dot: { width: 10, height: 10, borderRadius: 5, margin: 3 },
  resultMsg: { fontSize: 13.5, lineHeight: 19, textAlign: "center", marginBottom: 14, paddingHorizontal: 8 },
  resultRow: { flexDirection: "row", alignItems: "center" },

  // Toàn màn hình
  block: { borderWidth: 1, borderRadius: 20, padding: 14, marginBottom: 12 },
  blockHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10 },
  verdict: { flexDirection: "row", alignItems: "center", borderRadius: 999, paddingVertical: 3, paddingHorizontal: 8 },
  verdictText: { fontSize: 12, fontWeight: "800", marginLeft: 3 },
  fsHead: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingTop: 10, paddingBottom: 12 },
  iconBtn: { width: 34, height: 34, borderRadius: 17, justifyContent: "center", alignItems: "center", marginLeft: 10 },
  chipRow: { flexDirection: "row", paddingHorizontal: 16, marginBottom: 2 },
  chip: { flexDirection: "row", alignItems: "center", borderWidth: 1, borderRadius: 999, paddingVertical: 6, paddingHorizontal: 12 },
  chipText: { fontSize: 12.5, fontWeight: "700", marginLeft: 6 },
  fsFoot: { position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: 14, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth },
});