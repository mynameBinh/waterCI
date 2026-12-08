import AsyncStorage from "@react-native-async-storage/async-storage";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  Easing,
  Image,
  PanResponder,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { PixelRatio } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AI_THEMES, getAiAvatarStyle } from "../context/aiThemes";
import { useAiAgent } from "../context/aiAgents";
import { useTheme } from "../context/ThemeContext";
import { haptic } from "../utils/feedback";
import { AVATAR_NATIVE_FACING, useAiAvatar } from "./AIChatModal";

// ── Nút AI nổi kiểu AssistiveTouch ──────────────────────────────────────────
//  • Mọi animation chạy bằng native driver (luồng UI): bay / hít mép / bong bóng vẫn mượt khi JS đang bận (vd. AI đang trả lời).
//    Vì vậy MỌI Animated.Value ở đây chỉ được dùng cho transform / opacity và luôn useNativeDriver: true (không trộn hai driver).
//  • Kéo đi bất cứ đâu trên màn hình; thả ra sẽ tự hít vào mép trái / phải gần nhất.
//  • Chạm nhẹ (không kéo) -> gọi onPress (mở khung chat).
//  • Nhớ vị trí lần trước (AsyncStorage), tự làm mờ khi không dùng.
//  • Né thanh dock phía dưới và tai thỏ / thanh trạng thái phía trên.
//  • BONG BÓNG TIN NHẮN: truyền prop `bubble={{ id, text, meta?, tone? }}` (tone="error" -> viền đỏ báo thất bại) -> AI "nhắn" ra ngay cạnh nút
//    (có hiệu ứng đang gõ rồi hiện chữ), tự biến mất, chạm vào để mở khung chat.
//    Tắt bằng cách đặt bubble = null (hoặc nghe onBubbleClose).
//  • BAY VÀO "GHẾ" KHI QUÉT: truyền prop `dockTarget={{ x, y, size }}` (tâm + đường kính huy hiệu trên ScanningOverlay)
//    -> nút bay tới đó (phóng to vừa huy hiệu, ẩn khỏi thao tác chạm). Đặt dockTarget = null -> bay về chỗ cũ.
//  • "HOÁ THÀNH CÁ": dockTarget có thêm `handoff: true` (chỗ cá "Bạn" ở tab Tôi) -> bay tới bằng timing (biết chính xác lúc tới nơi),
//    tới nơi gọi onDockSettle(true) rồi tự mờ đi để nơi vẽ cá hiện cá thế chỗ (cá có nhấp nhô, núp sau sóng). Rời chỗ -> hiện lại + onDockSettle(false).

const SIZE = 56; // kích thước nút
const MARGIN = 8; // khoảng cách tới mép màn hình
const TAP_SLOP = 8; // kéo ít hơn số px này vẫn tính là "chạm"
const IDLE_MS = 3000; // sau bấy lâu không đụng tới thì làm mờ
const IDLE_OPACITY = 0.55;
const IDLE_OPACITY_TRANSPARENT = 0.8; // ảnh đã xoá phông mà mờ tới 0.55 nhìn như bị nhoè -> chỉ mờ nhẹ
const STORAGE_KEY = "ai_fab_position_v1";

// Ảnh nút được vẽ to gấp HI_RES lần rồi thu lại -> phóng to / nhún không bị mờ.
// Dùng 2 (tỉ lệ thu 2:1 được GPU lọc mịn). Thử 3 thì viền bị RĂNG CƯA; đặt 1 = tắt hiệu ứng này để so sánh.
const HI_RES = 2;
// Hiệu ứng nhún (lún xuống khi chạm, nhấc lên khi kéo) làm ảnh bị lấy mẫu lại mỗi khung hình -> dễ mờ.
// false = bỏ nhún, nút chỉ di chuyển (ảnh luôn sắc nét); true = bật lại hiệu ứng cũ.
const PRESS_FX = false;
// Khi bay vào huy hiệu quét / lưu check-in: false = giữ nguyên kích thước nút (chỉ bay tới, không phóng to) -> ảnh không mờ.
const DOCK_SCALE = false;
// Chuyển giao nút -> cá "Bạn": cá hiện đủ (nằm sau nút, cùng cỡ) rồi nút mới mờ đi. Số này = thời gian chờ trước khi nút bắt đầu mờ;
// phải >= thời gian cá hiện dần (CoupleHeart: MINE_FADE_IN) để hai bên không cùng bán trong suốt (nhấp nháy).
const HANDOFF_FADE_DELAY = 200;
const HANDOFF_FADE_MS = 180;

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
const snapPx = (v) => Math.round(v * PixelRatio.get()) / PixelRatio.get(); // làm tròn theo pixel thật -> ảnh không bị nội suy lệch nửa pixel khi kéo

const TYPING_MS = 850; // "đang gõ…" trước khi hiện chữ
const BUBBLE_GAP = 10;

// 3 chấm nhấp nháy giống Messenger
const TypingDots = memo(function TypingDots({ color }) {
  const dots = useRef([0, 1, 2].map(() => new Animated.Value(0.3))).current;
  useEffect(() => {
    const loops = dots.map((d, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(i * 160),
          Animated.timing(d, { toValue: 1, duration: 280, useNativeDriver: true }),
          Animated.timing(d, { toValue: 0.3, duration: 280, useNativeDriver: true }),
          Animated.delay(320 - i * 160),
        ]),
      ),
    );
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [dots]);
  return (
    <View style={styles.dotsRow}>
      {dots.map((d, i) => (
        <Animated.View key={i} style={[styles.dot, { backgroundColor: color, opacity: d }]} />
      ))}
    </View>
  );
});

const FloatingAIButton = memo(function FloatingAIButton({
  onPress,
  bottomInset = 96, // vùng dock phía dưới cần tránh (chưa gồm safe-area)
  bubble = null, // { id, text, meta? } -> bong bóng tin nhắn từ AI
  onBubbleClose,
  dockTarget = null, // { x, y, size, face?, handoff? } | null -> bay tới huy hiệu của ScanningOverlay
  onDockSettle, // (boolean) -> chỉ với dockTarget.handoff: true = nút đã tới nơi và mờ đi (cá thế chỗ), false = nút hiện lại để rời đi
  hidden = false, // true -> nút thu nhỏ + mờ đi (khi khung chat đang mở), false -> bật lại có hiệu ứng nảy
  badge = false, // true -> chấm đỏ ở góc nút: còn check-in bị từ chối đang chờ giải thích (bong bóng đã tắt vẫn bấm vào nút được)
}) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const avatar = useAiAvatar(); // ảnh AI đổi theo màu theme
  const { colors, aiThemeKey } = useTheme();
  const { name: agentName } = useAiAgent(); // tên agent đang chọn (không còn cố định "Tiểu Đậu")
  // Riêng nút nổi: áp style của AI-theme (phóng to / bỏ bo tròn / resizeMode) và bỏ nền trắng tròn nếu ảnh đã xoá phông
  const avatarStyle = getAiAvatarStyle(aiThemeKey);
  const transparentFab = AI_THEMES[aiThemeKey]?.rounded === false;
  const idleOpacityRef = useRef(IDLE_OPACITY);
  idleOpacityRef.current = transparentFab ? IDLE_OPACITY_TRANSPARENT : IDLE_OPACITY;

  const bounds = {
    minX: MARGIN,
    maxX: Math.max(MARGIN, width - SIZE - MARGIN),
    minY: insets.top + MARGIN,
    maxY: Math.max(insets.top + MARGIN, height - insets.bottom - bottomInset - SIZE),
  };
  const boundsRef = useRef(bounds);
  boundsRef.current = bounds;

  const onPressRef = useRef(onPress);
  onPressRef.current = onPress;
  const onCloseRef = useRef(onBubbleClose);
  onCloseRef.current = onBubbleClose;

  // Vị trí mặc định: mép phải, hơi cao hơn dock
  const x = useRef(new Animated.Value(bounds.maxX)).current;
  const y = useRef(new Animated.Value(Math.max(bounds.minY, bounds.maxY - 80))).current;
  const scale = useRef(new Animated.Value(1)).current; // chỉ dùng cho hiệu ứng chạm / kéo / ẩn (thay đổi nhỏ)
  // Phóng to khi bay vào huy hiệu. Ảnh bên trong được vẽ ở độ phân giải gấp HI_RES lần (xem styles.hiRes) nên
  // phóng to / nhún bằng transform vẫn sắc nét; trước đây iOS chỉ giải mã ảnh đúng 56pt rồi kéo giãn -> mờ.
  const dockScale = useRef(new Animated.Value(1)).current;
  const opacity = useRef(new Animated.Value(1)).current;
  const hide = useRef(new Animated.Value(hidden ? 1 : 0)).current; // 0 = hiện, 1 = ẩn
  const liftedRef = useRef(false);

  useEffect(() => {
    if (hidden) Animated.timing(hide, { toValue: 1, duration: 140, useNativeDriver: true }).start();
    else Animated.spring(hide, { toValue: 0, useNativeDriver: true, friction: 5, tension: 140 }).start();
  }, [hidden, hide]);

  const posRef = useRef({ x: bounds.maxX, y: Math.max(bounds.minY, bounds.maxY - 80) });
  const startRef = useRef({ x: 0, y: 0 });
  const sideRef = useRef("right"); // "left" | "right"
  const [side, setSide] = useState("right"); // bản state của sideRef (để bong bóng đổi bên)
  // Lật ngang ảnh để agent luôn quay đầu VÀO phía trong màn hình (1 = giữ nguyên, -1 = lật). Xoay mượt qua 0 như "quay đầu".
  const flip = useRef(new Animated.Value(side === AVATAR_NATIVE_FACING ? -1 : 1)).current;
  // dockTarget.face ("right" | "left") = hướng nhìn khi đứng ở "ghế" (vd. thế chỗ cá "Bạn" nhìn sang phải); không có -> quay đầu vào trong màn hình như thường
  const dockFace = dockTarget?.face;
  const faceSide = dockFace === "right" ? "left" : dockFace === "left" ? "right" : side;
  useEffect(() => {
    Animated.timing(flip, {
      toValue: faceSide === AVATAR_NATIVE_FACING ? -1 : 1,
      duration: 220,
      useNativeDriver: true,
    }).start();
  }, [faceSide, flip]);
  const yRatioRef = useRef(null); // 0..1 trong khoảng minY..maxY (để thích ứng khi đổi kích thước màn hình)
  const idleTimer = useRef(null);
  const loadedRef = useRef(false);

  // theo dõi vị trí hiện tại
  useEffect(() => {
    const ix = x.addListener(({ value }) => (posRef.current.x = value));
    const iy = y.addListener(({ value }) => (posRef.current.y = value));
    return () => {
      x.removeListener(ix);
      y.removeListener(iy);
      clearTimeout(idleTimer.current);
      clearTimeout(returnTimer.current);
      clearTimeout(fadeTimer.current);
    };
  }, [x, y]);

  const wake = useRef(() => {
    clearTimeout(idleTimer.current);
    Animated.timing(opacity, { toValue: 1, duration: 120, useNativeDriver: true }).start();
  }).current;

  const scheduleIdle = useRef(() => {
    clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(() => {
      Animated.timing(opacity, { toValue: idleOpacityRef.current, duration: 350, useNativeDriver: true }).start();
    }, IDLE_MS);
  }).current;

  const persist = useRef(() => {
    const b = boundsRef.current;
    const span = Math.max(1, b.maxY - b.minY);
    yRatioRef.current = clamp((posRef.current.y - b.minY) / span, 0, 1);
    AsyncStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ side: sideRef.current, yRatio: yRatioRef.current }),
    ).catch(() => {});
  }).current;

  // Hít vào mép gần nhất rồi lưu lại
  const snap = useRef(() => {
    const b = boundsRef.current;
    const centerX = posRef.current.x + SIZE / 2;
    const side = centerX < (b.minX + b.maxX + SIZE) / 2 ? "left" : "right";
    sideRef.current = side;
    setSide(side);
    const toY = clamp(posRef.current.y, b.minY, b.maxY);
    Animated.parallel([
      Animated.spring(x, {
        toValue: side === "left" ? b.minX : b.maxX,
        useNativeDriver: true,
        friction: 7,
        tension: 70,
      }),
      Animated.spring(y, { toValue: toY, useNativeDriver: true, friction: 8 }),
    ]).start();
    persist();
    scheduleIdle();
  }).current;

  // Nạp vị trí đã lưu (1 lần)
  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (!alive || !raw) return;
        const saved = JSON.parse(raw);
        if (saved?.side === "left" || saved?.side === "right") {
          sideRef.current = saved.side;
          setSide(saved.side);
        }
        if (typeof saved?.yRatio === "number") yRatioRef.current = clamp(saved.yRatio, 0, 1);
      })
      .catch(() => {})
      .finally(() => {
        loadedRef.current = true;
        applyLayout(false);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Đặt lại vị trí theo mép + tỉ lệ Y đã nhớ (khi xoay máy / đổi kích thước)
  const applyLayout = (animated) => {
    const b = boundsRef.current;
    const toX = sideRef.current === "left" ? b.minX : b.maxX;
    const ratio = yRatioRef.current;
    const toY =
      ratio == null
        ? clamp(posRef.current.y, b.minY, b.maxY)
        : b.minY + ratio * (b.maxY - b.minY);
    if (animated) {
      Animated.parallel([
        Animated.spring(x, { toValue: toX, useNativeDriver: true }),
        Animated.spring(y, { toValue: toY, useNativeDriver: true }),
      ]).start();
    } else {
      x.setValue(toX);
      y.setValue(toY);
    }
    scheduleIdle();
  };

  useEffect(() => {
    if (loadedRef.current && !dockedRef.current) applyLayout(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [width, height, insets.top, insets.bottom, bottomInset]);

  // ── Bay vào huy hiệu của ScanningOverlay rồi bay về ──────────────────────
  const [docked, setDocked] = useState(false);
  const dockedRef = useRef(false);
  const homeRef = useRef(null); // vị trí cũ trước khi bay đi
  const returnTimer = useRef(null); // chờ một nhịp rồi mới bay về: chuyển bước (quét -> chọn ml -> lưu) nút không bị bay về giữa chừng
  const dockX = dockTarget?.x;
  const dockY = dockTarget?.y;
  const dockSize = dockTarget?.size;
  const dockHandoff = !!dockTarget?.handoff;
  const settledRef = useRef(false); // đã tới ghế handoff và mờ đi (cá đang thế chỗ)
  const targetLiveRef = useRef(false); // dockTarget MỚI NHẤT còn tồn tại không (chặn callback của chuyến bay đã bị huỷ giữa chừng)
  const fadeTimer = useRef(null); // chờ cá "Bạn" hiện đủ rồi mới mờ nút
  const handoffFade = useRef(new Animated.Value(1)).current; // 1 = nút hiện, 0 = đã nhường chỗ cho cá
  const onDockSettleRef = useRef(onDockSettle);
  onDockSettleRef.current = onDockSettle;

  useEffect(() => {
    const b = boundsRef.current;
    targetLiveRef.current = dockX != null && dockY != null;
    clearTimeout(fadeTimer.current); // huỷ lần mờ nút đang chờ (bay lại / rời ghế)
    // đang nhường chỗ cho cá mà ghế đổi / biến mất -> hiện nút lại, báo nơi vẽ cá mờ cá đi
    if (settledRef.current && !dockHandoff) {
      settledRef.current = false;
      onDockSettleRef.current?.(false);
      Animated.timing(handoffFade, { toValue: 1, duration: 140, useNativeDriver: true }).start();
    }
    if (dockX != null && dockY != null) {
      clearTimeout(returnTimer.current);
      if (!dockedRef.current) {
        dockedRef.current = true;
        if (!homeRef.current) homeRef.current = { ...posRef.current }; // đang bay về dở mà bị gọi đi lại -> giữ chỗ cũ thật, không lấy toạ độ lưng chừng
        x.stopAnimation();
        y.stopAnimation();
        setDocked(true);
        wake();
        clearTimeout(idleTimer.current);
      }
      const scaleTo = DOCK_SCALE && dockSize ? dockSize / SIZE : 1; // handoff: KHÔNG phóng to nút khi bay (cá tự lớn dần lúc hiện ra)
      if (dockHandoff) {
        const fly = { duration: 440, easing: Easing.out(Easing.cubic), useNativeDriver: true };
        Animated.parallel([
          Animated.timing(x, { toValue: dockX - SIZE / 2, ...fly }),
          Animated.timing(y, { toValue: dockY - SIZE / 2, ...fly }),
          // KHÔNG đụng tới dockScale: nút giữ nguyên cỡ suốt chuyến bay
        ]).start(({ finished }) => {
          // bị ngắt, hoặc ghế đã biến mất lúc đang bay (chuyển tab quá nhanh) -> KHÔNG nhập hình, nếu không nút mờ đi mà chẳng có cá nào thế chỗ
          if (!finished || !dockedRef.current || !targetLiveRef.current) return;
          settledRef.current = true;
          onDockSettleRef.current?.(true); // -> cá "Bạn" bắt đầu hiện (nằm sau nút, nút vẫn đặc 100%)
          fadeTimer.current = setTimeout(() => {
            if (!settledRef.current || !targetLiveRef.current) return;
            Animated.timing(handoffFade, { toValue: 0, duration: HANDOFF_FADE_MS, useNativeDriver: true }).start();
          }, HANDOFF_FADE_DELAY);
        });
      } else {
        Animated.parallel([
          Animated.spring(x, { toValue: dockX - SIZE / 2, useNativeDriver: true, friction: 8, tension: 55 }),
          Animated.spring(y, { toValue: dockY - SIZE / 2, useNativeDriver: true, friction: 8, tension: 55 }),
          Animated.spring(dockScale, { toValue: scaleTo, useNativeDriver: true, friction: 7, tension: 70 }),
        ]).start();
      }
    } else if (dockedRef.current) {
      clearTimeout(returnTimer.current);
      returnTimer.current = setTimeout(() => {
        if (!dockedRef.current) return;
        dockedRef.current = false;
        targetLiveRef.current = false;
        // chốt chặn: dù đang ở trạng thái nào cũng phải hiện nút lại + báo nơi vẽ cá mờ cá đi
        clearTimeout(fadeTimer.current);
        if (settledRef.current) {
          settledRef.current = false;
          onDockSettleRef.current?.(false);
        }
        Animated.timing(handoffFade, { toValue: 1, duration: 140, useNativeDriver: true }).start();
        const home = homeRef.current; // giữ tới khi nút về hẳn chỗ cũ
        const toX = sideRef.current === "left" ? b.minX : b.maxX;
        const toY = clamp(home ? home.y : posRef.current.y, b.minY, b.maxY);
        Animated.parallel([
          Animated.spring(x, { toValue: toX, useNativeDriver: true, friction: 8, tension: 55 }),
          Animated.spring(y, { toValue: toY, useNativeDriver: true, friction: 8, tension: 55 }),
          Animated.spring(dockScale, { toValue: 1, useNativeDriver: true, friction: 7, tension: 70 }),
        ]).start(() => {
          if (dockedRef.current) return; // lại có bước bay đi mới -> giữ nguyên trạng thái bay
          // kể cả khi bị ngắt bởi applyLayout (đổi kích thước...) vẫn phải thoát trạng thái docked, nếu không nút kẹt pointerEvents="none"
          homeRef.current = null;
          handoffFade.setValue(1);
          setDocked(false);
          scheduleIdle();
        });
      }, 180);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dockX, dockY, dockSize, dockHandoff]);

  // ── Bong bóng tin nhắn ──────────────────────────────────────────────────
  const bAnim = useRef(new Animated.Value(0)).current;
  const [shown, setShown] = useState(null); // giữ nội dung để còn chạy hiệu ứng biến mất
  const [typing, setTyping] = useState(false);
  const bubbleTimers = useRef([]);
  const clearBubbleTimers = () => {
    bubbleTimers.current.forEach(clearTimeout);
    bubbleTimers.current = [];
  };

  useEffect(() => {
    clearBubbleTimers();
    if (!bubble) {
      Animated.timing(bAnim, { toValue: 0, duration: 180, useNativeDriver: true }).start(() => {
        setShown(null);
        scheduleIdle();
      });
      return undefined;
    }
    setShown(bubble);
    setTyping(true);
    wake();
    bAnim.setValue(0);
    Animated.spring(bAnim, { toValue: 1, useNativeDriver: true, friction: 7, tension: 90 }).start();
    bubbleTimers.current.push(setTimeout(() => setTyping(false), TYPING_MS));
    const life = Math.min(10000, (bubble.tone === "error" ? 6000 : 4500) + (bubble.text?.length || 0) * 45);
    bubbleTimers.current.push(setTimeout(() => onCloseRef.current?.(), TYPING_MS + life));
    return clearBubbleTimers;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bubble?.id]);

  const bubbleW = Math.min(width - SIZE - MARGIN * 2 - BUBBLE_GAP - 4, 270);
  const bubbleX = useMemo(
    () => (side === "right" ? Animated.add(x, -(bubbleW + BUBBLE_GAP)) : Animated.add(x, SIZE + BUBBLE_GAP)),
    [side, x, bubbleW],
  );

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => !dockedRef.current,
      onMoveShouldSetPanResponder: () => !dockedRef.current,
      onPanResponderGrant: () => {
        x.stopAnimation();
        y.stopAnimation();
        startRef.current = { ...posRef.current };
        wake();
        liftedRef.current = false;
        Animated.spring(scale, { toValue: PRESS_FX ? 0.88 : 1, useNativeDriver: true, friction: 7, tension: 200 }).start(); // lún xuống khi chạm
      },
      onPanResponderMove: (_, g) => {
        const b = boundsRef.current;
        if (!liftedRef.current && Math.hypot(g.dx, g.dy) > TAP_SLOP) {
          liftedRef.current = true;
          Animated.spring(scale, { toValue: PRESS_FX ? 1.1 : 1, useNativeDriver: true, friction: 6 }).start(); // nhấc lên khi kéo
        }
        x.setValue(snapPx(clamp(startRef.current.x + g.dx, b.minX, b.maxX)));
        y.setValue(snapPx(clamp(startRef.current.y + g.dy, b.minY, b.maxY)));
      },
      onPanResponderRelease: (_, g) => {
        Animated.spring(scale, { toValue: 1, useNativeDriver: true, friction: 4, tension: 160 }).start();
        const isTap = Math.hypot(g.dx, g.dy) < TAP_SLOP;
        const origin = { x: posRef.current.x + SIZE / 2, y: posRef.current.y + SIZE / 2 }; // lấy trước khi hít vào mép
        snap();
        if (isTap) {
          haptic.tap();
          onPressRef.current?.(origin);
        }
      },
      onPanResponderTerminate: () => {
        Animated.spring(scale, { toValue: 1, useNativeDriver: true, friction: 6 }).start();
        snap();
      },
    }),
  ).current;

  const isErr = shown?.tone === "error";

  return (
    <>
    {shown && !hidden && (
      <Animated.View
        pointerEvents="box-none"
        style={[
          styles.bubbleHost,
          {
            width: bubbleW,
            alignItems: side === "right" ? "flex-end" : "flex-start",
            transform: [{ translateX: bubbleX }, { translateY: y }],
          },
        ]}
      >
        <Animated.View
          style={{
            opacity: bAnim,
            transform: [
              { translateX: bAnim.interpolate({ inputRange: [0, 1], outputRange: [side === "right" ? 26 : -26, 0] }) },
              { scale: bAnim.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] }) },
            ],
          }}
        >
          <TouchableOpacity
            activeOpacity={0.9}
            onPress={() => {
              onCloseRef.current?.();
              onPressRef.current?.({ x: posRef.current.x + SIZE / 2, y: posRef.current.y + SIZE / 2 });
            }}
            accessibilityRole="button"
            accessibilityLiveRegion="polite"
            accessibilityLabel={`${agentName}: ${shown.text}`}
            style={[
              styles.bubble,
              {
                backgroundColor: colors.card,
                borderColor: isErr ? "#ef4444" : colors.border,
                borderWidth: isErr ? 1.5 : StyleSheet.hairlineWidth,
                // góc "đuôi" hướng về nút AI
                ...(side === "right" ? { borderTopRightRadius: 6 } : { borderTopLeftRadius: 6 }),
              },
            ]}
          >
            {typing ? (
              <TypingDots color={colors.textMuted} />
            ) : (
              <>
                <Text style={[styles.bubbleName, { color: isErr ? "#ef4444" : colors.primary }]}>
                  {isErr ? `${agentName} · chưa được rồi` : agentName}
                </Text>
                <Text numberOfLines={4} style={[styles.bubbleText, { color: colors.text }]}>
                  {shown.text}
                </Text>
                {!!shown.meta && (
                  <Text numberOfLines={1} style={[styles.bubbleMeta, { color: colors.textMuted }]}>
                    {shown.meta}
                  </Text>
                )}
              </>
            )}
          </TouchableOpacity>
        </Animated.View>
      </Animated.View>
    )}
    <Animated.View
      {...pan.panHandlers}
      pointerEvents={docked || hidden ? "none" : "auto"}
      accessible
      accessibilityRole="button"
      accessibilityLabel={`Trò chuyện với ${agentName}`}
      onAccessibilityTap={() => onPressRef.current?.({ x: posRef.current.x + SIZE / 2, y: posRef.current.y + SIZE / 2 })}
      style={[
        styles.fab,
        docked && styles.fabDocked, // nổi trên cả ScanningOverlay (zIndex 1000)
        transparentFab && styles.fabTransparent,
        {
          opacity: Animated.multiply(Animated.multiply(opacity, handoffFade), hide.interpolate({ inputRange: [0, 1], outputRange: [1, 0] })),
          transform: [
            { translateX: x },
            { translateY: y },
            { scale: Animated.multiply(Animated.multiply(scale, dockScale), hide.interpolate({ inputRange: [0, 1], outputRange: [1, 0.4] })) },
          ],
        },
      ]}
    >
      <Animated.View
        pointerEvents="none"
        style={[styles.hiRes, { transform: [{ scale: 1 / HI_RES }, { scaleX: flip }] }]}
      >
        <Image source={avatar} fadeDuration={0} resizeMethod="scale" style={[styles.img, avatarStyle]} />
      </Animated.View>
      {badge && <View pointerEvents="none" style={[styles.badge, { borderColor: colors.card }]} />}
    </Animated.View>
    </>
  );
});

export default FloatingAIButton;

const styles = StyleSheet.create({
  fab: {
    position: "absolute",
    left: 0,
    top: 0,
    width: SIZE,
    height: SIZE,
    borderRadius: 999, // tròn ở mọi kích thước (nút to ra khi bay vào huy hiệu)
    zIndex: 999,
    elevation: 24, // Android: nổi trên dock
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.28,
    shadowRadius: 8,
    backgroundColor: "#ffffff",
  },
  fabDocked: { zIndex: 1002, elevation: 40 },
  // ảnh xoá phông: bỏ nền trắng + khung tròn (giữ elevation để vẫn nổi trên dock ở Android)
  fabTransparent: { backgroundColor: "transparent", borderRadius: 0 },
  // vùng vẽ ảnh to gấp HI_RES lần nút, thu lại bằng transform và căn giữa nút
  hiRes: {
    position: "absolute",
    width: SIZE * HI_RES,
    height: SIZE * HI_RES,
    left: -(SIZE * (HI_RES - 1)) / 2,
    top: -(SIZE * (HI_RES - 1)) / 2,
    transform: [{ scale: 1 / HI_RES }],
  },
  img: { width: "100%", height: "100%", borderRadius: 999 },
  badge: { position: "absolute", top: 1, right: 1, width: 14, height: 14, borderRadius: 7, backgroundColor: "#ef4444", borderWidth: 2 },
  bubbleHost: {
    position: "absolute",
    left: 0,
    top: 0,
    zIndex: 998,
    elevation: 23,
  },
  bubble: {
    maxWidth: "100%",
    minWidth: 64,
    minHeight: 40,
    justifyContent: "center",
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.18,
    shadowRadius: 8,
  },
  bubbleName: { fontSize: 11.5, fontWeight: "800", marginBottom: 2 },
  bubbleText: { fontSize: 14.5, lineHeight: 20, fontWeight: "500" },
  bubbleMeta: { fontSize: 11.5, marginTop: 4 },
  dotsRow: { flexDirection: "row", alignItems: "center", height: 20 },
  dot: { width: 7, height: 7, borderRadius: 4, marginHorizontal: 2.5 },
});