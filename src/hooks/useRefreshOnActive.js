import { useEffect } from "react";
import { AppState } from "react-native";

export function useRefreshOnActive(load) {
  useEffect(() => {
    load();
    const sub = AppState.addEventListener("change", (state) => state === "active" && load());
    return () => sub.remove();
  }, [load]);
}
