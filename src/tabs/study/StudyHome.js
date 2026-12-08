// Màn đầu tab Học tập: 2 thẻ chế độ + khung tiến độ hôm nay
import { Ionicons } from "@expo/vector-icons";
import { memo, useEffect, useRef, useState } from "react";
import { Animated, Easing, Pressable, Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { styles } from "./styles";
import {
  LETTERS,
  mix,
  MODES,
  NIB,
  PEN_RED,
  tint,
  TRACK_H,
  useAccent,
} from "./theme";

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

export { ModeButton, TodayProgress };
