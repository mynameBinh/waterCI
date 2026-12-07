// =============================================================================
// CoupleTab — tab "Cặp đôi" ở dock (chuyển toàn bộ từ thẻ Cặp đôi của tab Tôi sang đây).
//   • Trên cùng bên trái: tiêu đề "♥ Cặp đôi" + dòng chữ nhỏ ngày bắt đầu quen nhau; bên phải: nút bánh răng mở Tuỳ chỉnh.
//   • Ngay dưới: khung CoupleHeart (ảnh nền biển + hai con cá) GHIM CỐ ĐỊNH, không cuộn theo nội dung bên dưới.
//     Chạm vào con cá của người kia -> mở tab "Theo dõi" (chỉ có khi Dashboard cho phép, qua onOpenTheoDoi).
//   • Phần cuộn bên dưới (CoupleHome): tiến độ cả hai · ô Nhật ký + ô Kỷ niệm.
//   • Chưa liên kết / đang chờ: hiện màn LinkIntro / LinkWaiting (có tim đôi riêng) thay cho khung ghim.
// =============================================================================
import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState, Image, Platform, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Skeleton } from "../components/couple/CoupleDiary";
import CoupleHeart, { coupleSeat, couplePartnerAnchor } from "../components/couple/CoupleHeart";
import CoupleHome from "../components/couple/CoupleHome";
import { LinkIntro, LinkWaiting } from "../components/couple/CoupleLink";
import { coupleHeartProps } from "../components/couple/CoupleSheet";
import PartnerActionBubble from "../components/couple/PartnerActionBubble";
import { Btn } from "../components/shared/FormControls";
import { avatarSource, useAvatarUri } from "../components/Avatar";
import { useTheme } from "../context/ThemeContext";

const localDay = () => {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};

const formatSinceDate = (raw) => {
  if (!raw) return "";
  const s = String(raw).split("T")[0];
  const parts = s.split("-");
  if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
  return s;
};

const COUPLE_PLAY_DELAY = 350;
const COUPLE_BG_SOURCES = {
  ocean: require("../../assets/background-couple/background-on-sea-blue.png"),
  pink: require("../../assets/background-couple/background-on-sea-pink.png"),
  yellow: require("../../assets/background-couple/background-on-sea-yellow.png"),
  green: require("../../assets/background-couple/background-on-sea-green.png"),
  purple: require("../../assets/background-couple/background-on-sea-purple.png"),
  orange: require("../../assets/background-couple/background-on-sea-orange.png"),
};
const COUPLE_BGS = Object.fromEntries(
  Object.entries(COUPLE_BG_SOURCES).map(([key, source]) => {
    const meta = Image.resolveAssetSource(source) || {};
    return [key, { source, ratio: meta.width && meta.height ? meta.width / meta.height : 0 }];
  }),
);
const getCoupleBg = (accentKey) => COUPLE_BGS[accentKey] || COUPLE_BGS.ocean;
const CARD_BORDER = 1.5;
const CARD_TOP = 14 + 20 + 12;
const AUTO_REFRESH_MS = 15000; // tab đang mở thì tự lấy dữ liệu mới mỗi bấy nhiêu ms
const SYNC_WAIT_MS = 1500; // vừa mở tab: chờ tối đa bấy nhiêu ms cho dữ liệu mới về rồi mới cho cá chạy hoạt ảnh (quá hạn thì chạy luôn)
const CONTENT_SHIFT = 20; // hạ mọi thứ nằm dưới tiêu đề xuống thêm bấy nhiêu px

const CoupleTab = memo(function CoupleTab({
  username,
  token,
  apiBase,
  couple,
  active = true,
  coupleSync = 0,
  onAiSeat,
  aiSeated = false,
  onOpenTheoDoi,
  onOpenGifts, // có hàm này (chỉ "embe") thì chạm cá của bản thân -> mở tab Quà tặng
  coupleCall,
  bottomPad = 110,
}) {
  const { colors, accentKey } = useTheme();
  const { c, failed, reload } = couple;
  const linked = !!c?.linked;
  const hasPartner = !!c?.partner_username;
  const partnerName = c?.partner_username;

  // ── state mở bảng Tuỳ chỉnh ──
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [partnerBubbleOpen, setPartnerBubbleOpen] = useState(false);

  // ── tải lại khi check-in xong / vừa mở tab ──
  const lastSync = useRef(coupleSync);
  useEffect(() => {
    if (!token || lastSync.current === coupleSync) return;
    lastSync.current = coupleSync;
    reload();
  }, [coupleSync, token, reload]);
  // Vừa mở tab: lấy dữ liệu mới TRƯỚC, trong lúc đó `syncing` = true -> cá chưa chạy hoạt ảnh (tránh chạy theo dữ liệu cũ rồi giật sang dữ liệu mới)
  const wasActive = useRef(active);
  const mountedRef = useRef(true);
  const [syncing, setSyncing] = useState(false);
  useEffect(() => () => { mountedRef.current = false; }, []);
  useEffect(() => {
    if (active && !wasActive.current && token) {
      let done = false;
      let cap = null;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(cap);
        if (mountedRef.current) setSyncing(false);
      };
      cap = setTimeout(finish, SYNC_WAIT_MS);
      setSyncing(true);
      Promise.resolve()
        .then(() => reload())
        .catch(() => {})
        .finally(finish);
    }
    wasActive.current = active;
  }, [active, token, reload]);

  // ── TỰ ĐỘNG LÀM MỚI: tab đang hiển thị -> tải lại định kỳ + ngay khi app quay lại từ nền ──
  const reloadRef = useRef(reload);
  useEffect(() => {
    reloadRef.current = reload;
  }, [reload]);
  const busyRef = useRef(false);
  const silentReload = useCallback(async () => {
    if (busyRef.current) return; // chưa xong lần trước thì bỏ qua, không chồng request
    busyRef.current = true;
    try {
      await reloadRef.current?.();
    } catch {
      /* im lặng: lần sau tự thử lại */
    } finally {
      busyRef.current = false;
    }
  }, []);
  useEffect(() => {
    if (!active || !token) return undefined;
    const id = setInterval(() => {
      if (AppState.currentState === "active") silentReload();
    }, AUTO_REFRESH_MS);
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") silentReload();
    });
    return () => {
      clearInterval(id);
      sub.remove();
    };
  }, [active, token, silentReload]);

  // ── ảnh đại diện (ảnh người kia lấy từ server) ──
  const myUri = useAvatarUri(username);
  const mySource = useMemo(
    () => avatarSource({ apiBase, token, username, version: c?.my_avatar_v }),
    [apiBase, token, username, c?.my_avatar_v],
  );
  const partnerSource = useMemo(
    () => avatarSource({ apiBase, token, username: partnerName, version: c?.partner_avatar_v }),
    [apiBase, token, partnerName, c?.partner_avatar_v],
  );
  const avatars = useMemo(
    () => ({ myName: username, myUri, mySource: myUri ? null : mySource, partnerSource }),
    [username, myUri, mySource, partnerSource],
  );

  // ── kéo để làm mới ──
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await reload();
    } finally {
      setRefreshing(false);
    }
  }, [reload]);
  const refreshControl = <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} colors={[colors.primary]} />;

  // ── Ảnh nền khung cá: bề rộng khung -> chiều cao ảnh đúng tỉ lệ ──
  const [cardW, setCardW] = useState(0);
  const [cardH, setCardH] = useState(0);
  const bgW = Math.max(0, cardW - CARD_BORDER * 2);
  const coupleBg = getCoupleBg(accentKey);
  const bgH = coupleBg.ratio && bgW ? bgW / coupleBg.ratio : 0;

  // ── Nút AI nổi "hoá" thành cá "Bạn" ──
  const { height: winH } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const heartRef = useRef(null);
  const [heartW, setHeartW] = useState(0);
  const [heartBox, setHeartBox] = useState({ x: 0, y: 0, h: 0 });
  const heartLive = linked ? coupleHeartProps(c, colors, couple.heart) : null;
  const flameOn = !!heartLive && !!heartLive.bothDone && (heartLive.streak || 0) > 0;
  const wantSeat = !!onAiSeat && !!heartLive;
  const seatOn = wantSeat && active && heartW > 0;
  const [gaveUp, setGaveUp] = useState(false);
  const seatSentRef = useRef(false);
  const hideMine = wantSeat && !aiSeated && !gaveUp;

  // ── Hoạt ảnh cá CHỈ chạy khi người dùng đang nhìn thấy tab ──
  const celebStore = `couple_celebrated:${username || ""}`;
  const [seenState, setSeenState] = useState({ store: "", value: "" });
  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(celebStore)
      .then((value) => {
        if (alive) setSeenState({ store: celebStore, value: value || "" });
      })
      .catch(() => {
        if (alive) setSeenState({ store: celebStore, value: "" });
      });
    return () => { alive = false; };
  }, [celebStore]);
  const seenLoaded = seenState.store === celebStore;
  const celebKey = flameOn ? `${localDay()}|${heartLive.streak}` : null;
  const skipCeleb = !!celebKey && seenLoaded && seenState.value === celebKey;

  const [playOn, setPlayOn] = useState(false);
  useEffect(() => {
    if (!active) {
      const frame = requestAnimationFrame(() => setPlayOn(false));
      return () => cancelAnimationFrame(frame);
    }
    if (hideMine || !seenLoaded || syncing) return undefined;
    const id = setTimeout(() => setPlayOn(true), COUPLE_PLAY_DELAY);
    return () => clearTimeout(id);
  }, [active, hideMine, seenLoaded, syncing]);
  useEffect(() => {
    if (!active || !playOn || !celebKey || skipCeleb) return undefined;
    const id = setTimeout(() => {
      AsyncStorage.setItem(celebStore, celebKey).catch(() => {});
    }, 3000);
    return () => clearTimeout(id);
  }, [active, playOn, celebKey, celebStore, skipCeleb]);

  const introPending = active && !playOn && !skipCeleb;
  const celebrationPending = !active && !!celebKey && !skipCeleb;
  // Chỉ hoãn phần "bùm" (bothDone) cho tới khi hoạt ảnh được phép chạy. TIẾN ĐỘ luôn lấy giá trị thật: trước đây introPending ép
  // myProgress/partnerProgress = 0 cho tới khi playOn bật (~COUPLE_PLAY_DELAY) nên mỗi lần vào lại tab cá bị về hai đầu rồi mới bơi lên.
  const heartP = !heartLive ? null : introPending || celebrationPending ? { ...heartLive, bothDone: false } : heartLive;
  const myProg = heartP?.myProgress ?? 0;
  const aiSeatedRef = useRef(aiSeated);
  useEffect(() => {
    aiSeatedRef.current = aiSeated;
  }, [aiSeated]);

  const measureSeat = useCallback(() => {
    if (!seatOn || !heartRef.current || aiSeatedRef.current) return;
    heartRef.current.measureInWindow((px, py, rw) => {
      if (!rw) return;
      const s = coupleSeat(heartW, flameOn ? 0 : myProg);
      const x = px + s.x;
      const y = py + s.y;
      if (y < insets.top + 8 || y > winH - insets.bottom - 110) {
        onAiSeat(null);
        return;
      }
      seatSentRef.current = true;
      onAiSeat({ x, y, size: s.size, face: "right", handoff: true });
    });
  }, [seatOn, heartW, myProg, flameOn, insets.top, insets.bottom, winH, onAiSeat]);

  useEffect(() => {
    if (!seatOn) {
      onAiSeat?.(null);
      seatSentRef.current = false;
      return undefined;
    }
    const resetFrame = requestAnimationFrame(() => setGaveUp(false));
    let tries = 0;
    const first = setTimeout(measureSeat, 110);
    const poll = setInterval(() => {
      if (aiSeatedRef.current || ++tries > 25) {
        clearInterval(poll);
        return;
      }
      measureSeat();
    }, 120);
    const giveUp = setTimeout(() => {
      if (!aiSeatedRef.current && !seatSentRef.current) setGaveUp(true);
    }, 2800);
    return () => {
      cancelAnimationFrame(resetFrame);
      clearTimeout(first);
      clearInterval(poll);
      clearTimeout(giveUp);
    };
  }, [seatOn, measureSeat, username, onAiSeat]);

  // rời tab / tab bị huỷ -> luôn trả nút AI về chỗ cũ (không để ghế treo lại)
  const onAiSeatRef = useRef(onAiSeat);
  useEffect(() => {
    onAiSeatRef.current = onAiSeat;
  }, [onAiSeat]);
  useEffect(
    () => () => {
      onAiSeatRef.current?.(null);
    },
    [],
  );

  // ── giao diện ──
  // Đã liên kết: bố cục CỐ ĐỊNH, không cuộn (đã có tự làm mới). Các màn chưa liên kết / đang tải cần nhập liệu -> vẫn cuộn được.
  const fixedLayout = !!c && hasPartner && linked;
  let body;
  if (!c) {
    body = failed ? (
      <View>
        <Text style={[styles.msg, { color: colors.textMuted }]}>Chưa tải được thông tin cặp đôi. Kiểm tra kết nối rồi thử lại nhé.</Text>
        <Btn colors={colors} ghost label="Thử lại" onPress={reload} style={styles.fullBtn} />
      </View>
    ) : (
      <Skeleton colors={colors} />
    );
  } else if (!hasPartner) {
    body = (
      <View style={[styles.panel, { backgroundColor: colors.card }]}>
        <LinkIntro colors={colors} couple={couple} myName={username} />
      </View>
    );
  } else if (!linked) {
    body = (
      <View style={[styles.panel, { backgroundColor: colors.card }]}>
        <LinkWaiting colors={colors} couple={couple} myName={username} />
      </View>
    );
  } else {
    body = (
      <>
        {failed && (
          <TouchableBanner colors={colors} onPress={reload} />
        )}
        <CoupleHome
          colors={colors}
          couple={couple}
          avatars={avatars}
          settingsOpen={settingsOpen}
          onCloseSettings={() => setSettingsOpen(false)}
        />
      </>
    );
  }

  return (
    <View style={styles.root}>
      {/* tiêu đề + ngày bắt đầu quen nhau + bánh răng tuỳ chỉnh góc trên bên phải */}
      <View style={styles.titleRow}>
        <View>
          <View style={styles.titleLine}>
            <Ionicons name="heart" size={22} color={colors.primary} />
            <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">
              Cặp đôi
            </Text>
          </View>
          {linked && !!c?.together_since && !c?.pending && (
            <Text style={[styles.sinceText, { color: colors.textMuted }]}>
              Bên nhau từ {formatSinceDate(c.together_since)}
            </Text>
          )}
        </View>

        <View style={{ flex: 1 }} />

        {linked && (
          <TouchableOpacity
            activeOpacity={0.75}
            onPress={() => setSettingsOpen(true)}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Tuỳ chỉnh cặp đôi"
            style={[styles.gearBtn, { backgroundColor: colors.primarySoft }]}
          >
            <Ionicons name="settings-outline" size={19} color={colors.primary} />
          </TouchableOpacity>
        )}
      </View>

      {/* khung cá ghim cố định (không nằm trong ScrollView) */}
      {linked && heartP && (
        <View
          style={[
            styles.card,
            { backgroundColor: colors.primarySoft, borderColor: colors.primaryBorder },
            bgH > 0 && { minHeight: bgH + CARD_BORDER * 2 },
          ]}
          onLayout={(e) => {
            setCardW(Math.round(e.nativeEvent.layout.width));
            setCardH(Math.ceil(e.nativeEvent.layout.height));
          }}
        >
          {bgH > 0 && (
            <Image
              source={coupleBg.source}
              resizeMode="stretch"
              fadeDuration={0}
              pointerEvents="none"
              style={{ position: "absolute", left: 0, bottom: 0, width: bgW, height: bgH }}
            />
          )}
          <View
            ref={heartRef}
            collapsable={false}
            onLayout={(e) => {
              const { x, y, width, height } = e.nativeEvent.layout;
              setHeartW(Math.round(width));
              setHeartBox({ x, y, h: height });
            }}
          >
            <CoupleHeart
              colors={colors}
              partnerName={partnerName}
              bleed={16}
              bleedBottom={
                bgH > 0 && cardH > 0 && heartBox.h > 0
                  ? Math.max(12, Math.ceil(cardH - CARD_BORDER - (heartBox.y + heartBox.h)) + 4)
                  : 12
              }
              backdrop={bgH > 0}
              labelColor={bgH > 0 ? "#ffffff" : undefined}
              hideMine={hideMine}
              {...heartP}
              celebrate={!skipCeleb}
              onPartnerPress={linked ? () => setPartnerBubbleOpen(true) : undefined}
              onMinePress={onOpenGifts}
            />
          </View>
          {partnerBubbleOpen && (
            <PartnerActionBubble
              // Neo theo ĐÚNG vị trí con cá của người kia (tính từ tiến độ hiện tại, cá bơi tới đâu mũi tên chỉ tới đó).
              // Toạ độ của lớp phủ là so với mép TRONG viền thẻ -> trừ CARD_BORDER. +14: phần ảnh cá trong suốt phía trên vòi nước.
              anchor={(() => {
                const a = couplePartnerAnchor(heartW, flameOn ? 1 : heartP?.partnerProgress ?? 0);
                return { cx: heartBox.x - CARD_BORDER + a.cx - 5, top: heartBox.y - CARD_BORDER + a.top + 14, h: a.h - 14 };
              })()}
              containerW={cardW - CARD_BORDER * 2}
              containerH={cardH - CARD_BORDER * 2}
              colors={colors}
              canFollow={!!onOpenTheoDoi}
              callDisabled={!coupleCall?.available}
              onCall={() => coupleCall?.start()}
              onFollow={onOpenTheoDoi}
              onClose={() => setPartnerBubbleOpen(false)}
            />
          )}
        </View>
      )}

      {fixedLayout ? (
        <View style={[styles.flex, { paddingTop: 12, paddingBottom: bottomPad }]}>{body}</View>
      ) : (
        <ScrollView
          style={styles.flex}
          contentContainerStyle={{ paddingTop: 12, paddingBottom: bottomPad }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={refreshControl}
        >
          {body}
        </ScrollView>
      )}
    </View>
  );
});

const TouchableBanner = ({ colors, onPress }) => (
  <Text
    onPress={onPress}
    accessibilityRole="button"
    style={[styles.banner, { backgroundColor: colors.primarySoft, color: colors.primaryText }]}
  >
    Chưa cập nhật được, đang hiện dữ liệu đã có. Chạm để thử lại.
  </Text>
);

export default CoupleTab;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  root: { flex: 1, paddingHorizontal: 20, paddingTop: Platform.OS === "android" ? 12 : 20 },
  titleRow: { flexDirection: "row", alignItems: "center", marginBottom: 12 + CONTENT_SHIFT },
  titleLine: { flexDirection: "row", alignItems: "center" },
  title: { fontSize: 22, fontWeight: "800", marginLeft: 8 },
  sinceText: { fontSize: 12.5, fontWeight: "600", marginTop: 2, marginLeft: 30 },
  gearBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  card: {
    borderRadius: 22,
    borderWidth: CARD_BORDER,
    paddingHorizontal: 16,
    paddingTop: CARD_TOP,
    paddingBottom: 12,
    overflow: "hidden",
  },
  panel: { borderRadius: 16, padding: 14 },
  msg: { fontSize: 13, lineHeight: 19 },
  fullBtn: { width: "100%", marginTop: 12 },
  banner: { fontSize: 12.5, fontWeight: "700", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, marginBottom: 10, overflow: "hidden" },
});