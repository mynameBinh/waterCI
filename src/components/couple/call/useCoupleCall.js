// =============================================================================
// useCoupleCall — bọc CallEngine cho React. Gọi MỘT lần ở DashboardScreen để cuộc gọi đến nhận được ở mọi tab.
//   enabled = đã liên kết cặp đôi. WebSocket chỉ mở khi app ở foreground (hoặc đang trong cuộc gọi), xuống nền thì đóng.
//   Trả về { ui, available, start, accept, hangup, toggleMute, toggleSpeaker }.
//   ui = { phase: idle|calling|ringing|connecting|active|ended, partner, muted, speaker, startedAt, note }
//   Cần: react-native-webrtc, react-native-incall-manager (xem CALL_SETUP.md).
// =============================================================================
import * as Haptics from "expo-haptics";
import Constants from "expo-constants";
import { requireOptionalNativeModule } from "expo";
import { useEffect, useMemo, useRef, useState } from "react";
import { AppState, Platform } from "react-native";
import { CallEngine, IDLE } from "./callEngine";

const foregroundCallService =
  Platform.OS === "android" ? requireOptionalNativeModule("CallForegroundService") : null;

const loadNativeCallDeps = () => {
  const expoGo =
    Constants.executionEnvironment === "storeClient" ||
    Constants.appOwnership === "expo";
  if (expoGo) return { incall: null, rtc: null };
  try {
    const inCallModule = require("react-native-incall-manager");
    const InCallManager = inCallModule.default || inCallModule;
    const webrtc = require("react-native-webrtc");
    return {
      incall: InCallManager,
      rtc: {
        RTCPeerConnection: webrtc.RTCPeerConnection,
        RTCSessionDescription: webrtc.RTCSessionDescription,
        mediaDevices: webrtc.mediaDevices,
      },
    };
  } catch {
    return { incall: null, rtc: null };
  }
};

export default function useCoupleCall({ token, apiBase, enabled }) {
  const tokenRef = useRef(token);
  const mounted = useRef(true);
  const [ui, setUi] = useState(IDLE);
  const [nativeDeps] = useState(loadNativeCallDeps);
  // Đóng token/mounted trong engine chỉ để engine đọc giá trị mới nhất trong callback; không đọc ref trong lúc render UI.
  // eslint-disable-next-line react-hooks/refs
  const [eng] = useState(() => new CallEngine({
      apiBase,
      getToken: () => tokenRef.current,
      rtc: nativeDeps.rtc,
      incall: nativeDeps.incall,
      foregroundCallService,
      haptics: () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning),
      keepWs: () => AppState.currentState === "active",
      onChange: (s) => { if (mounted.current) setUi(s); },
  }));

  useEffect(() => {
    tokenRef.current = token;
  }, [token]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      eng.dispose();
    };
  }, [eng]);

  // Mở WebSocket khi foreground + đã liên kết; đóng khi xuống nền (trừ lúc đang gọi). Không có timer/ping nào khác.
  useEffect(() => {
    if (!enabled || !token) {
      eng.setWanted(false);
      return undefined;
    }
    if (eng.state.phase === "idle") eng.reset(); // token đổi -> nối lại bằng token mới
    const sync = () => eng.setWanted(AppState.currentState === "active" || eng.state.phase !== "idle");
    sync();
    const sub = AppState.addEventListener("change", (st) => {
      if (st === "active") {
        eng.retries = 0;
        eng.onAppForeground();
      }
      sync();
    });
    return () => {
      sub.remove();
      eng.setWanted(false);
    };
  }, [enabled, token, eng]);

  return useMemo(
    () => ({
      ui,
      available: eng.available,
      start: () => eng.start(),
      accept: () => eng.accept(),
      hangup: () => eng.hangup(),
      toggleMute: () => eng.toggleMute(),
      toggleSpeaker: () => eng.toggleSpeaker(),
    }),
    [ui, eng],
  );
}
