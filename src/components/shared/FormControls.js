import { ActivityIndicator, StyleSheet, Text, TextInput, TouchableOpacity } from "react-native";

export const Btn = ({ colors, label, onPress, busy, ghost, disabled, style }) => (
  <TouchableOpacity
    onPress={onPress}
    disabled={busy || disabled}
    activeOpacity={0.8}
    accessibilityRole="button"
    accessibilityLabel={label}
    accessibilityState={{ disabled: !!(busy || disabled), busy: !!busy }}
    style={[
      styles.btn,
      ghost
        ? { borderWidth: 1, borderColor: colors.border, backgroundColor: "transparent", opacity: disabled ? 0.5 : 1 }
        : { backgroundColor: colors.primary, opacity: disabled ? 0.5 : 1 },
      style,
    ]}
  >
    {busy ? (
      <ActivityIndicator size="small" color={ghost ? colors.primary : "#fff"} />
    ) : (
      <Text style={[styles.btnText, { color: ghost ? colors.text : "#fff" }]}>{label}</Text>
    )}
  </TouchableOpacity>
);

export const Input = ({ colors, ...p }) => (
  <TextInput
    placeholderTextColor={colors.textMuted}
    {...p}
    style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.background }, p.style]}
  />
);

const styles = StyleSheet.create({
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, fontSize: 14 },
  btn: { minWidth: 72, height: 38, borderRadius: 10, alignItems: "center", justifyContent: "center", paddingHorizontal: 14 },
  btnText: { fontWeight: "700", fontSize: 13.5 },
});
