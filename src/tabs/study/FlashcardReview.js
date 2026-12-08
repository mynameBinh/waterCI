// Flashcard lật thẻ: tổng kết bộ từ hôm nay / tổng ôn trắc nghiệm
import { Ionicons } from "@expo/vector-icons";
import { useRef, useState } from "react";
import { Animated, Easing, Pressable, Text, TouchableOpacity, View } from "react-native";

import { styles } from "./styles";
import { PAPER_INK, PAPER_MUTED, PEN_RED, useAccent } from "./theme";
import { InfoRow, Paper, PrimaryBtn } from "./ui";
import { fmtOrigin, originLabel, tap } from "./utils";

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

export { FlashcardReview };
