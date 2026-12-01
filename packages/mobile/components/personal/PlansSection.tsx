import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useThemedStyles, type Theme } from "../../hooks/use-theme";
import { useLanguage } from "../../lib/language";
import { usePlans } from "../../lib/plans-context";
import { PlanFormSheet } from "../plans/PlanFormSheet";
import { Button } from "../ui/Button";

/** Personal-page entry point for creating study plans; saved plans remain available through their scheduled tasks. */
export function PlansSection() {
  const { t } = useLanguage();
  const s = useThemedStyles(makeStyles);
  const { items, ready, locked } = usePlans();
  const [planning, setPlanning] = useState(false);

  return <View>
    {ready && !locked
      ? <Text style={s.hint}>{t("Saved plans: {count}").replace("{count}", String(items.length))}</Text>
      : <Text style={s.hint}>{t("Plans are loading or cannot be changed right now.")}</Text>}
    <Button label={t("Build a plan")} onPress={() => setPlanning(true)} style={s.button} />
    {planning && <PlanFormSheet visible onClose={() => setPlanning(false)} />}
  </View>;
}

const makeStyles = (t: Theme) => StyleSheet.create({
  hint: { ...t.type.body, color: t.colors.mutedForeground },
  button: { marginTop: t.space.md },
});
