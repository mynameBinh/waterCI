// Khung Tạo trắc nghiệm: ra đề bằng AI, làm bài, giảng lại câu sai, tổng ôn
import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as DocumentPicker from "expo-document-picker";
import { File as ExpoFile } from "expo-file-system";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";

import { FlashcardReview } from "./FlashcardReview";
import { FILE_MAX, FILE_TYPES, fileIcon } from "./SetupWizard";
import { styles } from "./styles";
import { LINE, PAPER_MUTED, PEN_RED, tint, useAccent } from "./theme";
import { LineBtn, Paper, PracticeRunner, PrimaryBtn } from "./ui";
import { tap, useReduceMotion } from "./utils";

/* ───────────────────────── Khung TRẮC NGHIỆM ───────────────────────── */
// Nguồn: tự viết (chọn số câu hoặc để AI quyết) / file (AI ra đủ câu phủ hết nội dung).
// Đúng -> tự sang câu sau. Sai -> AI giảng lại, người dùng tự bấm "Câu tiếp". Xong hết -> tổng ôn bằng flashcard.
const QUIZ_COUNTS = [null, 5, 10, 15, 20]; // null = AI tự quyết
// Đề đang làm lưu TẠM trong máy (theo từng tài khoản): chuyển tab / tắt app rồi quay lại vẫn chọn làm tiếp được.
// Tách 3 khoá: đề (ghi 1 lần khi tạo), tiến độ (vài chục byte, ghi mỗi câu), lời AI giảng (ghi khi có lời mới).
// Giải phóng: làm xong tổng ôn / tạo đề mới / bỏ dở quá 7 ngày / đăng xuất (App.js xoá mọi khoá "study.quiz").
const QUIZ_PREFIX = "study.quiz";
const QUIZ_TTL = 7 * 24 * 3600 * 1000;
const quizKeys = (owner) => {
  const b = `${QUIZ_PREFIX}.v2:${owner || "_"}`;
  return { deck: `${b}:deck`, prog: `${b}:prog`, lect: `${b}:lect` };
};
const clearQuiz = (K) => AsyncStorage.multiRemove([K.deck, K.prog, K.lect]).catch(() => {});
const NO_PROG = { idx: 0, right: 0, round: 0, queue: null, wrongs: [], card: 0 };

// AI giảng khi chọn sai (gọi một lần mỗi câu, giữ lại nếu quay lại)
function QuizLecture({ api, q, picked, colors, cache, onSaved }) {
  const A = useAccent();
  const key = `${q.q}|${picked}`;
  const [text, setText] = useState(cache.current.get(key) || "");
  const [err, setErr] = useState("");
  const [n, setN] = useState(0);
  useEffect(() => {
    if (cache.current.get(key)) return;
    let alive = true;
    setErr("");
    api("/api/study/quiz/explain", {
      method: "POST",
      body: JSON.stringify({ q: q.q, options: q.options, answer: q.answer, picked, note: q.card?.back || null }),
    })
      .then((r) => {
        cache.current.set(key, r.text);
        onSaved?.();
        if (alive) setText(r.text);
      })
      .catch((e) => alive && setErr(e.message || "AI chưa giảng được"));
    return () => {
      alive = false;
    };
  }, [key, n]); // eslint-disable-line react-hooks/exhaustive-deps

  if (text) return <Text style={[styles.noteText, { color: colors.text }]}>{text}</Text>;
  if (err)
    return (
      <TouchableOpacity onPress={() => (tap(), setN((x) => x + 1))} accessibilityRole="button" accessibilityLabel="Thử giảng lại">
        <Text style={[styles.noteText, { color: PEN_RED }]}>{err}. Chạm để thử lại.</Text>
      </TouchableOpacity>
    );
  return (
    <View style={styles.statusRow}>
      <ActivityIndicator size="small" color={A.quiz} />
      <Text style={[styles.small, styles.flex, { color: colors.textMuted }]}>AI đang giảng lại câu này…</Text>
    </View>
  );
}

function QuizPanel({ api, colors, owner }) {
  const A = useAccent();
  const reduceMotion = useReduceMotion();
  const [view, setView] = useState("boot"); // boot | resume | input | loading | run
  const [stage, setStage] = useState("play"); // đề đang ở phần: play | cards | done
  const [prog, setProg] = useState(NO_PROG);
  const [source, setSource] = useState("text"); // text | file
  const [content, setContent] = useState("");
  const [count, setCount] = useState(null);
  const [file, setFile] = useState(null); // { name, mime, uri, size }
  const [quiz, setQuiz] = useState(null);
  const [err, setErr] = useState("");
  const lectures = useRef(new Map());
  const K = useMemo(() => quizKeys(owner), [owner]);

  useEffect(() => {
    let alive = true;
    AsyncStorage.removeItem(`${QUIZ_PREFIX}.v1`).catch(() => {}); // bản cũ (không theo tài khoản)
    AsyncStorage.multiGet([K.deck, K.prog, K.lect])
      .then(([[, deck], [, pg], [, lect]]) => {
        if (!alive) return;
        const d = deck ? JSON.parse(deck) : null;
        const p = pg ? JSON.parse(pg) : null;
        const fresh = p && Date.now() - (p.at || 0) < QUIZ_TTL;
        if (d?.quiz?.questions?.length && p && fresh && p.stage !== "done") {
          lectures.current = new Map(Object.entries(lect ? JSON.parse(lect) : {}));
          setQuiz(d.quiz);
          setStage(p.stage || "play");
          setProg({ ...NO_PROG, ...p.prog });
          setView("resume");
        } else {
          if (deck || pg) clearQuiz(K); // hết hạn / đã xong / thiếu dữ liệu -> giải phóng
          setView("input");
        }
      })
      .catch(() => alive && setView("input"));
    return () => {
      alive = false;
    };
  }, [K]);
  // Đề: chỉ ghi khi tạo đề / làm lại đề (quiz đổi). Tiến độ: ghi mỗi câu. Xong tổng ôn -> xoá hết.
  useEffect(() => {
    if (quiz) AsyncStorage.setItem(K.deck, JSON.stringify({ quiz })).catch(() => {});
  }, [quiz, K]);
  useEffect(() => {
    if (!quiz) return;
    if (stage === "done") clearQuiz(K);
    else AsyncStorage.setItem(K.prog, JSON.stringify({ stage, prog, at: Date.now() })).catch(() => {});
  }, [quiz, stage, prog, K]);
  const saveLectures = useCallback(() => {
    AsyncStorage.setItem(K.lect, JSON.stringify(Object.fromEntries(lectures.current))).catch(() => {});
  }, [K]);
  const onProgress = useCallback((st) => setProg((p) => ({ ...p, ...st })), []);
  const onCardIndex = useCallback((card) => setProg((p) => ({ ...p, card })), []);
  const unfinished = !!quiz && stage !== "done";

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
      setFile({ name: a.name || "tai-lieu", mime: a.mimeType || "", uri: a.uri, size: a.size || 0 });
    } catch (e) {
      setErr(e?.message || "Không mở được file, bạn thử lại nhé.");
    }
  };

  const create = async () => {
    Keyboard.dismiss();
    tap();
    setErr("");
    setView("loading");
    try {
      let r;
      if (source === "file") {
        const data = await new ExpoFile(file.uri).base64();
        r = await api("/api/study/quiz/file", { method: "POST", body: JSON.stringify({ name: file.name, mime: file.mime, data }) });
      } else {
        r = await api("/api/study/quiz", { method: "POST", body: JSON.stringify({ content: content.trim(), count }) });
      }
      const questions = (r.questions || []).filter((q) => Array.isArray(q.options) && q.options.length === 4);
      if (!questions.length) throw new Error("AI chưa ra được câu nào, bạn bấm tạo lại nhé.");
      if (r.failed_parts > 0)
        Alert.alert("Chưa đọc hết file", `AI đọc lỗi ${r.failed_parts} trên ${r.parts} phần của file, đề có thể thiếu một số ý. Bạn có thể tạo lại sau.`);
      lectures.current = new Map();
      AsyncStorage.removeItem(K.lect).catch(() => {});
      setQuiz({ title: r.title || "Trắc nghiệm", questions, key: Date.now() });
      setProg(NO_PROG);
      setStage("play");
      setView("run");
    } catch (e) {
      setErr(e.message);
      setView("input");
    }
  };
  const replay = () => {
    tap();
    setQuiz((z) => ({ ...z, key: Date.now() }));
    saveLectures(); // lời giảng của đề này dùng lại được khi làm lại
    setProg(NO_PROG);
    setStage("play");
    setView("run");
  };

  if (view === "boot") {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={A.quiz} />
      </View>
    );
  }
  if (view === "resume" && unfinished) {
    const n = quiz.questions.length;
    const retry = stage === "play" && prog.round > 0;
    const left = retry ? (prog.queue?.length || 0) - prog.idx : 0;
    const where =
      stage === "cards"
        ? `Đang tổng ôn, thẻ ${Math.min(prog.card + 1, n)} trên ${n}`
        : retry
          ? `Đang làm lại câu sai, còn ${Math.max(0, left)} câu`
          : prog.idx >= n && prog.wrongs?.length
            ? `Còn ${prog.wrongs.length} câu sai cần làm lại`
            : `Đã làm ${prog.idx} trên ${n} câu, đúng ${prog.right}`;
    const done = stage === "cards" ? prog.card : retry ? prog.idx : prog.idx;
    const of = retry ? prog.queue?.length || 1 : n;
    return (
      <ScrollView contentContainerStyle={styles.panelScroll} showsVerticalScrollIndicator={false}>
        <Text style={[styles.h1, { color: colors.text }]}>Đề đang làm dở</Text>
        <Paper style={styles.resumeCard} top={14 + LINE}>
          <Text style={styles.qText} numberOfLines={3}>
            {quiz.title}
          </Text>
          <Text style={[styles.resumeMeta, { color: PAPER_MUTED }]}>{where}</Text>
          <View style={[styles.resumeBar, { backgroundColor: A.rule }]}>
            <View
              style={[
                styles.resumeFill,
                { backgroundColor: A.quizBg, width: `${Math.min(100, Math.round((done / Math.max(1, of)) * 100))}%` },
              ]}
            />
          </View>
        </Paper>
        <PrimaryBtn label="Tiếp tục" icon="play" color={A.quizBg} fg={A.quizFg} onPress={() => (tap(), setView("run"))} />
        <LineBtn label="Tạo đề mới" color={A.quiz} onPress={() => (tap(), setView("input"))} style={styles.resumeNew} />
      </ScrollView>
    );
  }
  if (view === "loading") {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={A.quiz} size="large" />
        <Text style={[styles.body, { color: colors.textMuted, marginTop: 12, textAlign: "center" }]}>
          {source === "file" ? "AI đang đọc file và ra đề, file dài có thể mất 1 đến 2 phút" : "AI đang ra đề"}
        </Text>
      </View>
    );
  }
  if (view === "run" && quiz && stage === "play") {
    return (
      <PracticeRunner
        key={quiz.key}
        items={quiz.questions}
        start={prog}
        onProgress={onProgress}
        title={quiz.title}
        colors={colors}
        accent={A.quiz}
        btnBg={A.quizBg}
        btnFg={A.quizFg}
        autoNextOnRight
        onExit={() => setView("resume")}
        onComplete={(right) => {
          setProg((p) => ({ ...p, right, card: 0 }));
          setStage("cards");
        }}
        renderPrompt={(q) => (
          <Paper style={styles.qCard} top={14 + LINE}>
            <Text style={styles.qText}>{q.q}</Text>
          </Paper>
        )}
        renderNote={(q, correct, picked) =>
          correct ? null : <QuizLecture key={`${quiz.key}-${q.q}`} api={api} q={q} picked={picked} colors={colors} cache={lectures} onSaved={saveLectures} />
        }
      />
    );
  }
  if (view === "run" && quiz && stage === "cards") {
    return (
      <FlashcardReview
        key={`cards-${quiz.key}`}
        quiz
        startIdx={prog.card}
        onIndex={onCardIndex}
        words={quiz.questions.map((q) => ({ word: q.card?.front || q.q, meaning: q.card?.back || q.options[q.answer] }))}
        colors={colors}
        reduceMotion={reduceMotion}
        onFinish={async () => setStage("done")}
      />
    );
  }
  if (view === "run" && quiz && stage === "done") {
    const score = prog.right;
    const total = quiz.questions.length;
    const ratio = total ? score / total : 0;
    return (
      <View style={styles.center}>
        <Text style={[styles.scoreBig, { color: A.quiz }]}>
          {score}
          <Text style={[styles.scoreOf, { color: colors.textMuted }]}>/{total}</Text>
        </Text>
        <Text style={[styles.h2, { color: colors.text, textAlign: "center" }]}>
          {ratio >= 0.8 ? "Thuộc bài rồi đấy!" : ratio >= 0.5 ? "Ổn rồi, giữ nhịp này nhé" : "Làm lại một lượt nữa cho chắc nhé"}
        </Text>
        <Text style={[styles.body, { color: colors.textMuted, textAlign: "center" }]}>Số câu đúng, đã tổng ôn xong</Text>
        <View style={styles.rowBtns}>
          <PrimaryBtn label="Làm lại đề" color={A.quizBg} fg={A.quizFg} onPress={replay} />
          <LineBtn label="Đề mới" color={A.quiz} onPress={() => setView("input")} />
        </View>
      </View>
    );
  }

  const ready = source === "file" ? !!file : content.trim().length >= 2;
  return (
    <ScrollView contentContainerStyle={styles.panelScroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      {unfinished && (
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => (tap(), setView("resume"))}
          accessibilityRole="button"
          accessibilityLabel={`Tiếp tục đề đang làm dở: ${quiz.title}`}
          style={[styles.resumeBanner, { borderColor: A.quiz, backgroundColor: tint(A.quiz, 12) }]}
        >
          <Ionicons name="play-circle-outline" size={20} color={A.quiz} />
          <Text style={[styles.resumeBannerText, { color: colors.text }]} numberOfLines={1}>
            Tiếp tục: {quiz.title}
          </Text>
          <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
        </TouchableOpacity>
      )}
      <Text style={[styles.h1, { color: colors.text }]}>Tạo trắc nghiệm từ nội dung</Text>
      <View style={styles.srcRow}>
        {[
          ["text", "create-outline", "Tự viết"],
          ["file", "document-attach-outline", "Thêm file"],
        ].map(([k, icon, label]) => {
          const on = source === k;
          return (
            <TouchableOpacity
              key={k}
              activeOpacity={0.85}
              onPress={() => {
                tap();
                setErr("");
                setSource(k);
                if (k === "file" && !file) pickFile();
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={label}
              style={[styles.srcTab, { borderColor: on ? A.quizBg : colors.border, backgroundColor: on ? A.quizBg : colors.card }]}
            >
              <Ionicons name={icon} size={18} color={on ? A.quizFg : colors.text} />
              <Text style={[styles.srcTabText, { color: on ? A.quizFg : colors.text }]}>{label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {source === "text" ? (
        <>
          <Paper style={styles.inputPaper} top={14 + LINE}>
            <TextInput
              value={content}
              onChangeText={setContent}
              placeholder="Ví dụ: Triết học về cây lúa"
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
                  key={String(n)}
                  activeOpacity={0.8}
                  onPress={() => {
                    tap();
                    setCount(n);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={n ? `${n} câu` : "AI tự quyết số câu"}
                  style={[styles.countTile, { borderColor: on ? A.quizBg : colors.border, backgroundColor: on ? A.quizBg : colors.card }]}
                >
                  {n ? (
                    <Text style={[styles.countNum, { color: on ? A.quizFg : colors.text }]}>{n}</Text>
                  ) : (
                    <Ionicons name="sparkles" size={22} color={on ? A.quizFg : colors.text} style={styles.countIcon} />
                  )}
                  <Text style={[styles.countUnit, { color: on ? A.quizFg : colors.textMuted, opacity: on ? 0.8 : 1 }]}>
                    {n ? "câu" : "AI quyết"}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </>
      ) : file ? (
        <View style={[styles.fileChip, styles.quizFile, { borderColor: colors.border, backgroundColor: colors.card }]}>
          <Ionicons name={fileIcon(file.name)} size={20} color={A.quiz} />
          <Text style={[styles.fileChipText, { color: colors.text }]} numberOfLines={2}>
            {file.name}
          </Text>
          <TouchableOpacity onPress={pickFile} hitSlop={8} accessibilityRole="button" accessibilityLabel="Đổi file">
            <Text style={[styles.fileChipAct, { color: A.quiz }]}>Đổi</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={pickFile}
          accessibilityRole="button"
          accessibilityLabel="Chọn file đề cương hoặc tài liệu"
          style={[styles.pickBox, { borderColor: A.quiz, backgroundColor: tint(A.quiz, 12) }]}
        >
          <Ionicons name="cloud-upload-outline" size={30} color={A.quiz} />
          <Text style={[styles.pickTitle, { color: colors.text }]}>Chọn file đề cương, tài liệu</Text>
          <Text style={[styles.small, { color: colors.textMuted, textAlign: "center" }]}>PDF, Word, Excel, ảnh chụp hoặc file chữ, tối đa 30MB</Text>
        </TouchableOpacity>
      )}

      {!!err && <Text style={[styles.err, { color: PEN_RED }]}>{err}</Text>}
      <PrimaryBtn label="Tạo trắc nghiệm" icon="sparkles" color={A.quizBg} fg={A.quizFg} disabled={!ready} onPress={create} />
    </ScrollView>
  );
}

export { QuizPanel };
