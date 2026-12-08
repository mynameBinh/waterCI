import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Image } from "expo-image";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AppState,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import Animated, {
  Easing,
  FadeInLeft,
  FadeInRight,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { useTheme } from "../context/ThemeContext";
import TrackingGoalsSection, { prefetchGoals } from "./TrackingGoalsSection";
import { API_BASE, EmptyState, PhotoGrid, SectionHeader, SummaryCard, thumbUrl } from "./trackingShared";
import { fetchWithTimeout, POLL_TIMEOUT_MS } from "../config/api";
import { usePolling } from "../hooks/usePolling";
import { SkeletonGrid, SkeletonList } from "../components/shared/Skeleton";

const BADGE_TITLE = "Bình đẹp zai vippro";
const REFRESH_INTERVAL_MS = 15000; // tự động cập nhật mỗi 15 giây (chỉ khi đang mở tab)
const IMAGE_CACHE_CLEAR_KEY = "theodoi_image_cache_last_cleared";
const IMAGE_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
let cacheClearInProgress = false;

async function clearTrackingImageCacheIfDue() {
  if (cacheClearInProgress) return;
  cacheClearInProgress = true;
  try {
    const saved = await AsyncStorage.getItem(IMAGE_CACHE_CLEAR_KEY);
    const lastCleared = saved ? Number(saved) : 0;
    const now = Date.now();
    if (saved && Number.isFinite(lastCleared) && now - lastCleared < IMAGE_CACHE_TTL_MS) return;

    await Promise.all([Image.clearMemoryCache(), Image.clearDiskCache()]);
    await AsyncStorage.setItem(IMAGE_CACHE_CLEAR_KEY, String(now));
  } catch {
    // Nếu không dọn được, giữ cache hiện tại và thử lại ở lần mở app tiếp theo.
  } finally {
    cacheClearInProgress = false;
  }
}

// Cache ở module-level: giữ lại dữ liệu của lần tải gần nhất để khi người
// dùng chuyển tab qua lại, component hiện luôn dữ liệu cũ (không loading
// spinner, không gọi API ngay) — việc cập nhật dữ liệu mới sẽ do polling
// mỗi 10 giây đảm nhiệm.
let cachedTargetInfo = null;
let cachedErrorMsg = null;
let hasFetchedOnce = false;

// ─── Component ───────────────────────────────────────────────────────────────
// Tab "Theo dõi": chỉ tài khoản có role "embe" mới xem được.
// Hiển thị thông tin của NGƯỜI DÙNG đang giữ danh hiệu "Bình đẹp zai vippro"
// (không phải người đang đăng nhập) — số lần uống trong ngày, ảnh + giờ
// check-in, và streak hiện tại của người đó. Dữ liệu lấy qua 1 API duy nhất:
// GET /api/tier-tracking?tier=<BADGE_TITLE>
export default function TrackingTab({ token, containerStyle, active = true }) {
  const { colors } = useTheme();
  const [section, setSection] = useState("water"); // "water" | "goals"

  // Thanh trượt (pill) chạy qua lại giữa 2 nút phân đoạn
  const [segW, setSegW] = useState(0);
  const pillX = useSharedValue(0);
  useEffect(() => {
    if (segW <= 0) return;
    pillX.value = withTiming(section === "goals" ? (segW - 8) / 2 : 0, {
      duration: 280,
      easing: Easing.out(Easing.cubic),
    });
  }, [section, segW, pillX]);
  const pillStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: pillX.value }],
  }));

  const [loading, setLoading] = useState(!hasFetchedOnce);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState(cachedErrorMsg);
  const [targetInfo, setTargetInfo] = useState(cachedTargetInfo); // { username, streak, total_checkins_today, checkins }

  const busy = useRef(false);

  // silent = true: không đụng tới state `loading` (dùng cho polling nền)
  const loadData = useCallback(
    async (silent = false) => {
      if (!token) return;
      if (busy.current) return; // đang có 1 request chạy -> không chồng thêm
      busy.current = true;
      if (!silent) setErrorMsg(null);
      try {
        const res = await fetchWithTimeout(
          `${API_BASE}/api/tier-tracking?tier=${encodeURIComponent(BADGE_TITLE)}`,
          { headers: { Authorization: `Bearer ${token}` } },
          POLL_TIMEOUT_MS,
        );

        if (res.status === 403) {
          const msg = 'Chỉ tài khoản "em bé" mới được xem thông tin này.';
          cachedErrorMsg = msg;
          cachedTargetInfo = null;
          setErrorMsg(msg);
          setTargetInfo(null);
          return;
        }
        if (res.status === 404) {
          const msg = `Hiện chưa có ai giữ danh hiệu "${BADGE_TITLE}".`;
          cachedErrorMsg = msg;
          cachedTargetInfo = null;
          setErrorMsg(msg);
          setTargetInfo(null);
          return;
        }
        if (!res.ok) throw new Error();

        const data = await res.json();
        cachedErrorMsg = null;
        setErrorMsg(null);
        // Dữ liệu không đổi -> không setState => không render lại cả danh sách ảnh
        if (JSON.stringify(data) !== JSON.stringify(cachedTargetInfo)) {
          cachedTargetInfo = data;
          setTargetInfo(data);
        }
      } catch {
        // Khi polling nền lỗi, giữ nguyên dữ liệu cũ, không hiện lỗi đè lên UI
        if (!silent) {
          const msg = "Không thể tải dữ liệu. Vui lòng thử lại.";
          cachedErrorMsg = msg;
          setErrorMsg(msg);
        }
      } finally {
        hasFetchedOnce = true;
        busy.current = false;
      }
    },
    [token],
  );

  // Lần đầu tiên (toàn app, chưa từng fetch): hiện loading rồi tải.
  // Những lần mount sau (chuyển tab qua lại): không tải lại ngay, dùng cache.
  useEffect(() => {
    if (!hasFetchedOnce) {
      setLoading(true);
      loadData().finally(() => setLoading(false));
    }
  }, [loadData]);

  // Tải trước tab "Mục tiêu" ở nền -> bấm sang là có dữ liệu ngay.
  useEffect(() => {
    prefetchGoals(token);
  }, [token]);

  // Cache ảnh Theo dõi chỉ giữ tối đa 24 giờ. Kiểm tra khi mở app/quay lại
  // foreground và định kỳ khi app đang hoạt động.
  useEffect(() => {
    clearTrackingImageCacheIfDue();
    const intervalId = setInterval(clearTrackingImageCacheIfDue, 60 * 60 * 1000);
    const appStateSub = AppState.addEventListener("change", (state) => {
      if (state === "active") clearTrackingImageCacheIfDue();
    });
    return () => {
      clearInterval(intervalId);
      appStateSub.remove();
    };
  }, []);

  // Polling chỉ chạy khi đang MỞ tab này và app ở foreground (xuống nền thì dừng).
  usePolling(() => loadData(true), REFRESH_INTERVAL_MS, !!active && !!token);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadData();
    setRefreshing(false);
  }, [loadData]);

  const checkins = (targetInfo?.checkins || []).map((c) => ({
    id: c.id,
    volume: c.volume_ml,
    time: c.time,
    date: c.date,
    imageUrl: thumbUrl(c.image_url),
  }));

  // Nạp sẵn ảnh vào cache để cuộn/mở tab là hiện ngay
  useEffect(() => {
    checkins.forEach((c) => {
      if (c.imageUrl) Image.prefetch(c.imageUrl).catch(() => {});
    });
  }, [targetInfo]); // eslint-disable-line react-hooks/exhaustive-deps
  const totalMlToday = checkins.reduce((sum, c) => sum + (c.volume || 0), 0);
  const streak = targetInfo?.streak ?? 0;

  return (
    <View style={[styles.container, containerStyle]}>
      {/* ── Header: danh hiệu người dùng ── */}
      <View style={styles.headerRow}>
        <View style={styles.badgeIconWrap}>
          <Ionicons name="star" size={22} color="#f59e0b" />
        </View>
        <View style={{ flex: 1, marginLeft: 10 }}>
          <Text style={[styles.badgeTitle, { color: colors.text }]}>{BADGE_TITLE}</Text>
          <Text style={[styles.badgeSub, { color: colors.textMuted }]}>
            {targetInfo?.username ? `Tài khoản: ${targetInfo.username}` : "Theo dõi hoạt động uống nước"}
          </Text>
        </View>
      </View>

      {/* ── Chuyển giữa theo dõi nước / mục tiêu ── */}
      <View
        style={[styles.segment, { backgroundColor: colors.card }]}
        onLayout={(e) => setSegW(Math.round(e.nativeEvent.layout.width))}
      >
        {segW > 0 && (
          <Animated.View
            pointerEvents="none"
            style={[styles.segmentPill, { width: (segW - 8) / 2, backgroundColor: colors.primary }, pillStyle]}
          />
        )}
        {[
          { key: "water", label: "Uống nước", icon: "water" },
          { key: "goals", label: "Mục tiêu", icon: "flag" },
        ].map((o) => {
          const on = section === o.key;
          return (
            <Pressable key={o.key} onPress={() => setSection(o.key)} style={styles.segmentItem}>
              <Ionicons name={o.icon} size={14} color={on ? "#ffffff" : colors.textMuted} />
              <Text style={[styles.segmentText, { color: on ? "#ffffff" : colors.textMuted }]}>{o.label}</Text>
            </Pressable>
          );
        })}
      </View>

      <Animated.View
        key={section}
        entering={(section === "goals" ? FadeInRight : FadeInLeft).duration(280).easing(Easing.out(Easing.cubic))}
        style={{ flex: 1 }}
      >
        {section === "goals" ? (
          <TrackingGoalsSection token={token} colors={colors} active={active} />
        ) : loading ? (
          <View style={{ marginTop: 6 }}>
            <SkeletonList rows={1} label="Đang tải thông tin theo dõi" />
            <SkeletonGrid count={6} columns={3} />
          </View>
        ) : errorMsg ? (
          <EmptyState colors={colors} icon="alert-circle-outline" text={errorMsg} />
        ) : (
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: 40 }}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
          >
            <SummaryCard
              colors={colors}
              icon="water"
              title="Uống nước hôm nay"
              subtitle={targetInfo?.username ? `Của ${targetInfo.username}` : undefined}
              stats={[
                { value: `${totalMlToday}`, label: "ml đã uống" },
                { value: `${targetInfo?.total_checkins_today ?? checkins.length}`, label: "lần check-in" },
                { value: `${streak}`, label: "streak", icon: "flame", iconColor: "#f97316" },
              ]}
            />

            <SectionHeader colors={colors} title="Lịch sử check-in hôm nay" count={checkins.length} />

            {checkins.length === 0 ? (
              <EmptyState colors={colors} icon="water-outline" text="Chưa có lần check-in nào hôm nay" />
            ) : (
              <PhotoGrid
                colors={colors}
                items={checkins}
                badge={(c) => (c.volume ? `+${c.volume}ml` : "")}
                placeholderIcon="water"
              />
            )}
          </ScrollView>
        )}
      </Animated.View>
    </View>
  );
}

// ─── Styles ──────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  container: { flex: 1 },

  headerRow: { flexDirection: "row", alignItems: "center", marginBottom: 16 },
  badgeIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "#fffbeb",
    justifyContent: "center",
    alignItems: "center",
  },
  badgeTitle: { fontSize: 16, fontWeight: "800" },
  badgeSub: { fontSize: 12, marginTop: 2 },

  segment: { flexDirection: "row", borderRadius: 14, padding: 4, marginBottom: 18 },
  segmentPill: { position: "absolute", top: 4, bottom: 4, left: 4, borderRadius: 11 },
  segmentItem: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 9,
    borderRadius: 11,
  },
  segmentText: { fontSize: 13, fontWeight: "800" },
});