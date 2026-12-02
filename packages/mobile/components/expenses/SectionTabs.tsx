import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useThemedStyles, type Theme } from "../../hooks/use-theme";
import { AppText } from "../ui/AppText";

type Props<T extends string> = { value: T; onChange: (value: T) => void; options: ReadonlyArray<{ value: T; label: string }> };

/** One row of equal-width segments: the four Expenses sections never wrap onto a second line. */
export function SectionTabs<T extends string>({ value, onChange, options }: Props<T>) {
  const s = useThemedStyles(styles);
  return <View accessibilityRole="tablist" style={s.row}>
    {options.map(option => {
      const selected = option.value === value;
      return <Pressable key={option.value} accessibilityRole="tab" accessibilityState={{ selected }} accessibilityLabel={option.label} onPress={() => onChange(option.value)} style={[s.segment, selected && s.selected]}>
        <AppText variant="caption" weight="bold" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} tone={selected ? undefined : "muted"} style={selected ? s.selectedText : undefined}>{option.label}</AppText>
      </Pressable>;
    })}
  </View>;
}

const styles = (t: Theme) => StyleSheet.create({
  row: { flexDirection: "row", backgroundColor: t.colors.muted, borderRadius: t.radius.pill, padding: 3, gap: 2 },
  segment: { flex: 1, minHeight: 40, borderRadius: t.radius.pill, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
  selected: { backgroundColor: t.colors.primary },
  selectedText: { color: t.colors.onPrimary },
});
