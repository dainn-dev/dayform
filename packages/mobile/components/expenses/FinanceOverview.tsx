import React from "react";
import { StyleSheet, View } from "react-native";
import { useThemedStyles, type Theme } from "../../hooks/use-theme";
import { categoryLabelKey, signedMoney } from "../../lib/finance-display";
import type { FinanceStateV2 } from "../../lib/finance-model";
import { financeReport } from "../../lib/finance-report";
import { useLanguage } from "../../lib/language";
import type { Currency } from "../../lib/money";
import { AppText } from "../ui/AppText";
import { Surface } from "../ui/Surface";

type Props = { state: FinanceStateV2; month: string; currency: Currency };
const TOP_CATEGORIES = 3;
const RECENT = 3;

export function FinanceOverview({ state, month, currency }: Props) {
  const { t, locale } = useLanguage();
  const s = useThemedStyles(styles);
  const yearMonth = month.slice(0, 7);
  const lastDay = new Date(Number(yearMonth.slice(0, 4)), Number(yearMonth.slice(5, 7)), 0).getDate();
  const view = financeReport(state, { from: `${yearMonth}-01`, to: `${yearMonth}-${String(lastDay).padStart(2, "0")}` }, { includeRecent: RECENT });
  const top = view.topCategories.slice(0, TOP_CATEGORIES);
  const biggest = Math.max(1, ...top.map(row => row.total ?? 0));
  const categoryName = (id: string) => state.categories.find(category => category.id === id)?.name ?? t(categoryLabelKey(id));
  const negative = view.net !== null && view.net < 0;
  return <View style={s.stack}>
    <Surface style={s.stats}>
      <Stat label={t("Income")} value={signedMoney(view.income, currency, locale)} />
      <Stat label={t("Expense")} value={signedMoney(view.expense, currency, locale)} />
      <Stat label={t("Net")} value={signedMoney(view.net, currency, locale)} danger={negative} />
    </Surface>
    {view.recent.length === 0
      ? <Surface><AppText tone="muted">{t("No transactions this month yet.")}</AppText></Surface>
      : <>
        {top.length > 0 && <Surface style={s.card}>
          <AppText variant="subtitle">{t("Top categories this month")}</AppText>
          {top.map(row => <View key={row.categoryId} style={s.line}>
            <View style={s.lineTop}><AppText numberOfLines={1} style={s.grow}>{categoryName(row.categoryId)}</AppText><AppText>{signedMoney(row.total, currency, locale)}</AppText></View>
            <View style={s.track}><View style={[s.fill, { width: `${row.total === null ? 0 : Math.max(4, row.total / biggest * 100)}%` }]} /></View>
          </View>)}
        </Surface>}
        <Surface style={s.card}>
          <AppText variant="subtitle">{t("Latest transactions")}</AppText>
          {view.recent.map(row => <View key={row.id} style={s.lineTop}>
            <View style={s.grow}><AppText numberOfLines={1}>{row.note || row.merchant || t(row.type === "income" ? "Income" : "Expense")}</AppText><AppText variant="caption" tone="muted" numberOfLines={1}>{categoryName(row.categoryId ?? "other")} · {row.date.slice(8, 10)}/{row.date.slice(5, 7)}</AppText></View>
            <AppText>{row.type === "income" ? "+" : "−"}{signedMoney(row.amount, currency, locale)}</AppText>
          </View>)}
        </Surface>
      </>}
  </View>;
}

function Stat({ label, value, danger = false }: { label: string; value: string; danger?: boolean }) {
  const s = useThemedStyles(styles);
  return <View style={s.stat}><AppText variant="caption" tone="muted" numberOfLines={1}>{label}</AppText><AppText variant="subtitle" tone={danger ? "danger" : undefined} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65}>{value}</AppText></View>;
}

const styles = (t: Theme) => StyleSheet.create({
  stack: { gap: t.space.md },
  stats: { flexDirection: "row", alignItems: "flex-start", gap: t.space.md },
  stat: { flex: 1, gap: t.space.xs },
  card: { gap: t.space.md },
  line: { gap: t.space.xs },
  lineTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: t.space.md },
  grow: { flex: 1 },
  track: { height: 8, backgroundColor: t.colors.track, borderRadius: t.radius.pill, overflow: "hidden" },
  fill: { height: 8, backgroundColor: t.colors.primary },
});
