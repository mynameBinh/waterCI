// Thành phần giao diện dùng chung: giấy kẻ dòng, nút, ô đáp án, phiên luyện, mặt chữ Hán
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Easing,
  Pressable,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from "react-native";

import { styles } from "./styles";
import { HILITE, LETTERS, LINE, PAPER_INK, PEN_RED, useAccent } from "./theme";
import { speak, tap } from "./utils";

const SpeakBtn = ({ text, lang, color, size = 18, style, label = "Nghe phát âm" }) =>
  text ? (
    <TouchableOpacity
      onPress={() => {
        tap();
        speak(text, lang);
      }}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={style}
    >
      <Ionicons name="volume-high-outline" size={size} color={color} />
    </TouchableOpacity>
  ) : null;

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
function PracticeRunner({ items, title, renderPrompt, renderNote, onAnswer, onExit, colors, accent, btnBg, btnFg, doneActions, autoNextOnRight, letters = true, doneNote, revealOnWrong = true, onComplete, fixed, noRetry, start, onProgress, onShow, headerExtra }) {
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
  // onShow(item): mỗi lần một câu hiện ra (câu mới, lượt làm lại câu sai) -> vd tự đọc từ
  const onShowRef = useRef(onShow);
  onShowRef.current = onShow;
  useEffect(() => {
    if (phase === "play" && item) onShowRef.current?.(item);
  }, [item, phase]);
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
        {headerExtra}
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
            {g.parts.map((p) => `${p.p} ${p.name || ""}${p.mean ? ` (${p.mean})` : ""}`.trim()).join(" + ")}
          </Text>
          {/* Cấu tạo: từng bộ vẽ / ghép từ gì, rồi các bộ ghép lại ra nghĩa gì — một đoạn liền như các dòng trên */}
          {(g.parts.some((p) => p.form) || !!g.how) && (
            <Text style={[styles.glyphLine, { color: colors.text }]}>
              <Text style={[styles.glyphKey, { color: colors.textMuted }]}>Cấu tạo </Text>
              {g.parts
                .filter((p) => p.form)
                .map((p) => `${p.p} ${p.form}`)
                .join("; ")}
              {g.parts.some((p) => p.form) && g.how ? ". " : ""}
              {g.how || ""}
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

export { BackLink, GlyphHints, InfoRow, LineBtn, Paper, PracticeRunner, PrimaryBtn, SpeakBtn };
