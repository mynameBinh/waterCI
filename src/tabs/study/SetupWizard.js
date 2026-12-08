// Thêm / sửa ngôn ngữ: 4 bước (ngôn ngữ, trình độ, nguồn từ, số từ mỗi ngày)
import { Ionicons } from "@expo/vector-icons";
import * as DocumentPicker from "expo-document-picker";
import { useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Easing,
  Keyboard,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";

import { styles } from "./styles";
import { PEN_RED, tint, useAccent } from "./theme";
import { BackLink, PrimaryBtn } from "./ui";
import { tap } from "./utils";

/* ───────────────────────── Thêm / sửa ngôn ngữ: 4 bước ───────────────────────── */
const STEP_TITLES = ["Bạn muốn học tiếng gì?", "Chọn trình độ", "Lấy từ vựng từ đâu?", "Mỗi ngày học bao nhiêu từ?"];
const FILE_TYPES = [
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-excel",
  "text/plain",
  "text/csv",
  "text/comma-separated-values",
  "image/*",
];
const FILE_MAX = 30 * 1024 * 1024;
const fileIcon = (name = "") =>
  /\.pdf$/i.test(name) ? "document-text-outline" : /\.(jpe?g|png|webp|heic)$/i.test(name) ? "image-outline" : /\.(xlsx?|csv)$/i.test(name) ? "grid-outline" : "document-outline";

// Thẻ chọn nguồn từ vựng (AI / file)
const SourceCard = ({ on, icon, title, desc, onPress, colors, A, children }) => (
  <TouchableOpacity
    activeOpacity={0.85}
    onPress={onPress}
    accessibilityRole="button"
    accessibilityState={{ selected: on }}
    accessibilityLabel={`${title}. ${desc}`}
    style={[styles.sourceCard, { borderColor: on ? A.vocab : colors.border, backgroundColor: on ? tint(A.vocab, 16) : colors.card }]}
  >
    <View style={[styles.sourceIcon, { backgroundColor: on ? A.vocabBg : tint(A.vocab, 18) }]}>
      <Ionicons name={icon} size={22} color={on ? A.vocabFg : A.vocab} />
    </View>
    <View style={styles.flex}>
      <Text style={[styles.sourceTitle, { color: colors.text }]}>{title}</Text>
      <Text style={[styles.sourceDesc, { color: colors.textMuted }]}>{desc}</Text>
      {children}
    </View>
    {on && <Ionicons name="checkmark-circle" size={22} color={A.vocab} />}
  </TouchableOpacity>
);

function SetupWizard({ catalog, counts, defaultCount, minCount = 10, maxCount = 50, taken, initial, onCancel, onSave, colors }) {
  const A = useAccent();
  const editing = !!initial?.language;
  const firstStep = editing ? 1 : 0;
  const [step, setStep] = useState(firstStep);
  const [language, setLanguage] = useState(initial?.language || null);
  const [level, setLevel] = useState(initial?.level || null);
  const [count, setCount] = useState(Math.max(minCount, initial?.daily_count || defaultCount));
  const [countText, setCountText] = useState(String(Math.max(minCount, initial?.daily_count || defaultCount)));
  const [source, setSource] = useState(initial?.source || "ai");
  const [file, setFile] = useState(null); // file mới chọn: { name, mime, uri, size }
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [err, setErr] = useState("");
  const pool = initial?.file_total || 0; // số từ đã lấy từ file trước đó
  const anim = useRef(new Animated.Value(1)).current;
  const lang = language ? catalog[language] : null;

  const goStep = (s) => {
    tap();
    anim.setValue(0);
    setStep(s);
    Animated.timing(anim, { toValue: 1, duration: 240, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  };
  const setCountSafe = (n) => {
    const v = Math.max(minCount, Math.min(maxCount, Math.round(n) || minCount));
    setCount(v);
    setCountText(String(v));
  };
  const typed = parseInt(countText, 10);
  const countErr =
    countText === "" || Number.isNaN(typed)
      ? `Nhập số từ, ít nhất ${minCount}`
      : typed < minCount
        ? `Ít nhất ${minCount} từ mỗi ngày để giữ chuỗi`
        : typed > maxCount
          ? `Tối đa ${maxCount} từ mỗi ngày`
          : "";

  const pickFile = async () => {
    setErr("");
    try {
      const res = await DocumentPicker.getDocumentAsync({ type: FILE_TYPES, copyToCacheDirectory: true, multiple: false });
      if (res.canceled) return;
      const a = res.assets?.[0];
      if (!a) return;
      if (a.size && a.size > FILE_MAX) {
        setErr(`"${a.name}" lớn quá 30MB, bạn chia nhỏ file rồi chọn lại nhé.`);
        return;
      }
      tap();
      setSource("file");
      setFile({ name: a.name || "tu-vung", mime: a.mimeType || "", uri: a.uri, size: a.size || 0 });
    } catch (e) {
      setErr(e?.message || "Không mở được file, bạn thử lại nhé.");
    }
  };

  const save = async () => {
    if (countErr) return;
    Keyboard.dismiss();
    setSaving(true);
    setErr("");
    setStatus("");
    try {
      await onSave({ language, level, daily_count: typed, source, file }, setStatus);
    } catch (e) {
      setErr(e.message);
      setStatus("");
      setSaving(false);
    }
  };

  const back = step > firstStep ? () => goStep(step - 1) : onCancel;
  return (
    <ScrollView contentContainerStyle={styles.panelScroll} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
      {back && <BackLink label={step > firstStep ? "Bước trước" : "Huỷ"} onPress={back} colors={colors} />}
      <View style={styles.stepBar}>
        {[0, 1, 2, 3].map((i) => (
          <View key={i} style={[styles.stepSeg, { backgroundColor: i <= step ? A.vocab : colors.border }]} />
        ))}
      </View>
      <Text style={[styles.stepCount, { color: colors.textMuted }]}>Bước {step + 1} trên 4</Text>
      <Text style={[styles.h1, { color: colors.text }]}>
        {step === 1 && lang ? `Trình độ ${lang.name.toLowerCase()}` : STEP_TITLES[step]}
      </Text>

      <Animated.View
        style={{ opacity: anim, transform: [{ translateX: anim.interpolate({ inputRange: [0, 1], outputRange: [20, 0] }) }] }}
      >
        {step === 0 && (
          <View style={styles.langGrid}>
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
                    styles.langTile,
                    { borderColor: on ? A.vocab : colors.border, backgroundColor: on ? tint(A.vocab, 18) : colors.card },
                    isTaken && { opacity: 0.45 },
                  ]}
                >
                  <Text style={styles.langTileFlag}>{c.flag}</Text>
                  <Text style={[styles.langTileName, { color: colors.text }]} numberOfLines={2}>
                    {c.name.replace(/^Tiếng /, "")}
                  </Text>
                  <Text style={[styles.langTileNative, { color: colors.textMuted }]} numberOfLines={1}>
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
              Theo thang {lang.scale}, từ dễ đến khó. Từ vựng, ví dụ và cách nhớ sẽ theo đúng trình độ bạn chọn.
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
                      { borderColor: on ? A.vocab : colors.border, backgroundColor: on ? tint(A.vocab, 18) : colors.card },
                    ]}
                  >
                    <Text style={[styles.levelKey, { color: on ? A.vocab : colors.text }]}>{lv.label}</Text>
                    <Text style={[styles.levelDesc, { color: colors.textMuted }]}>{lv.desc}</Text>
                    {on && <Ionicons name="checkmark" size={18} color={A.vocab} />}
                  </TouchableOpacity>
                );
              })}
            </View>
          </>
        )}

        {step === 2 && (
          <>
            <Text style={[styles.body, { color: colors.textMuted }]}>
              Từ nào bạn trả lời đúng sẽ được lưu lại, không ra lại nữa, và 3 ngày sau quay lại để ôn.
            </Text>
            <View style={styles.list}>
              <SourceCard
                on={source === "ai"}
                icon="sparkles-outline"
                title="AI tạo từ"
                desc="Mỗi ngày AI chọn từ mới đúng trình độ, không trùng từ đã học."
                onPress={() => {
                  tap();
                  setSource("ai");
                  goStep(3);
                }}
                colors={colors}
                A={A}
              />
              <SourceCard
                on={source === "file"}
                icon="document-attach-outline"
                title="Từ file của bạn"
                desc="Tải PDF, Word, Excel, ảnh chụp hoặc file chữ, tối đa 30MB. AI đọc và lấy từ vựng ra, mỗi ngày học dần."
                onPress={() => (file || pool ? (tap(), setSource("file")) : pickFile())}
                colors={colors}
                A={A}
              >
                {source === "file" && (file || pool > 0) && (
                  <View style={[styles.fileChip, { borderColor: colors.border }]}>
                    <Ionicons name={file ? fileIcon(file.name) : "albums-outline"} size={16} color={A.vocab} />
                    <Text style={[styles.fileChipText, { color: colors.text }]} numberOfLines={1}>
                      {file ? file.name : `Đã có ${pool} từ, còn ${initial?.file_left || 0} từ chưa học`}
                    </Text>
                    <TouchableOpacity onPress={pickFile} hitSlop={8} accessibilityRole="button" accessibilityLabel={file ? "Đổi file" : "Thêm file"}>
                      <Text style={[styles.fileChipAct, { color: A.vocab }]}>{file ? "Đổi" : "Thêm file"}</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </SourceCard>
            </View>
            {!!err && <Text style={[styles.err, { color: PEN_RED }]}>{err}</Text>}
            {source === "file" && (file || pool > 0) && (
              <PrimaryBtn label="Tiếp" icon="arrow-forward" color={A.vocabBg} fg={A.vocabFg} onPress={() => goStep(3)} />
            )}
          </>
        )}

        {step === 3 && (
          <>
            <Text style={[styles.body, { color: colors.textMuted }]}>
              {lang?.flag} {lang?.name}, {lang?.levels.find((l) => l.key === level)?.label},{" "}
              {source === "file" ? "từ file của bạn" : "AI tạo từ"}.{" "}
              {editing ? "Bộ từ hôm nay giữ nguyên, thay đổi áp dụng từ ngày mai." : "Bạn có thể đổi lại bất cứ lúc nào."}
            </Text>
            <View style={[styles.countInputRow, { borderColor: countErr ? PEN_RED : colors.border, backgroundColor: colors.card }]}>
              <TouchableOpacity
                onPress={() => (tap(), setCountSafe((Number.isNaN(typed) ? count : typed) - 1))}
                disabled={!Number.isNaN(typed) && typed <= minCount}
                hitSlop={8}
                style={styles.countStep}
                accessibilityRole="button"
                accessibilityLabel="Bớt một từ"
              >
                <Ionicons name="remove" size={22} color={colors.text} />
              </TouchableOpacity>
              <View style={styles.countInputMid}>
                <TextInput
                  value={countText}
                  onChangeText={(t) => setCountText(t.replace(/[^0-9]/g, "").slice(0, 3))}
                  onBlur={() => !countErr && setCountSafe(typed)}
                  keyboardType="number-pad"
                  returnKeyType="done"
                  maxLength={3}
                  selectTextOnFocus
                  style={[styles.countInput, { color: colors.text }]}
                  accessibilityLabel={`Số từ mỗi ngày, từ ${minCount} đến ${maxCount}`}
                />
                <Text style={[styles.countInputUnit, { color: colors.textMuted }]}>từ mỗi ngày</Text>
              </View>
              <TouchableOpacity
                onPress={() => (tap(), setCountSafe((Number.isNaN(typed) ? count : typed) + 1))}
                disabled={!Number.isNaN(typed) && typed >= maxCount}
                hitSlop={8}
                style={styles.countStep}
                accessibilityRole="button"
                accessibilityLabel="Thêm một từ"
              >
                <Ionicons name="add" size={22} color={colors.text} />
              </TouchableOpacity>
            </View>
            <Text style={[styles.small, { color: countErr ? PEN_RED : colors.textMuted }]}>
              {countErr || `Ít nhất ${minCount} từ mỗi ngày để giữ chuỗi, tối đa ${maxCount}.`}
            </Text>
            <View style={styles.countRow}>
              {counts.map((n) => {
                const on = typed === n;
                return (
                  <TouchableOpacity
                    key={n}
                    activeOpacity={0.8}
                    onPress={() => {
                      tap();
                      setCountSafe(n);
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={`${n} từ mỗi ngày`}
                    style={[styles.countTile, { borderColor: on ? A.vocabBg : colors.border, backgroundColor: on ? A.vocabBg : colors.card }]}
                  >
                    <Text style={[styles.countNum, { color: on ? A.vocabFg : colors.text }]}>{n}</Text>
                    <Text style={[styles.countUnit, { color: on ? A.vocabFg : colors.textMuted, opacity: on ? 0.8 : 1 }]}>từ</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            {!!err && <Text style={[styles.err, { color: PEN_RED }]}>{err}</Text>}
            <PrimaryBtn
              label={editing ? "Lưu thay đổi" : "Lưu và bắt đầu"}
              icon="checkmark"
              color={A.vocabBg} fg={A.vocabFg}
              disabled={!language || !level || !!countErr || (source === "file" && !file && !pool)}
              loading={saving}
              onPress={save}
            />
            {!!status && (
              <View style={styles.statusRow}>
                <ActivityIndicator size="small" color={A.vocab} />
                <Text style={[styles.small, styles.flex, { color: colors.textMuted }]}>{status}</Text>
              </View>
            )}
          </>
        )}
      </Animated.View>
    </ScrollView>
  );
}

export { FILE_MAX, FILE_TYPES, fileIcon, SetupWizard };
