import React from "react";
import { StyleSheet, TextInput, View } from "react-native";
import { useThemedStyles, useTheme, type Theme } from "../../hooks/use-theme";
import { useFinance } from "../../lib/finance-context";
import type { FinanceSort, FinanceTransactionQuery } from "../../lib/finance-query";
import { useLanguage } from "../../lib/language";
import { AppText } from "../ui/AppText";
import { Chip } from "../ui/Chip";

type Props = { value: FinanceTransactionQuery; onChange: (value: FinanceTransactionQuery) => void };
const SORTS: FinanceSort[] = ["date-newest", "date-oldest", "amount-high", "amount-low"];
const SORT_LABEL: Record<FinanceSort, string> = { "date-newest": "Newest", "date-oldest": "Oldest", "amount-high": "Highest amount", "amount-low": "Lowest amount" };
const BUILTIN_CATEGORIES = ["food", "transport", "home", "shopping", "health", "fun", "other", "salary", "bonus", "freelance", "business", "investment", "refund", "other-income"];

export function TransactionFilters({ value, onChange }: Props) {
  const finance = useFinance(); const { t } = useLanguage(); const s = useThemedStyles(styles);
  const set = <K extends keyof FinanceTransactionQuery>(key: K, next: FinanceTransactionQuery[K]) => onChange({ ...value, [key]: next });
  const categories = [...BUILTIN_CATEGORIES, ...finance.categories.filter(category => !category.archived).map(category => category.id)];
  const categoryLabel = (id: string) => finance.categories.find(category => category.id === id)?.name ?? t(id);
  return <View style={s.stack}>
    <AppText variant="label">{t("Type")}</AppText><View style={s.row}>{[null, "expense", "income"].map(type => <Chip key={type ?? "all"} label={t(type === null ? "All types" : type === "expense" ? "Expense" : "Income")} selected={value.type === type} onPress={() => set("type", type as FinanceTransactionQuery["type"])} />)}</View>
    <AppText variant="label">{t("Category")}</AppText><View style={s.row}><Chip label={t("All categories")} selected={value.categoryId === null} onPress={() => set("categoryId", null)} />{categories.map(id => <Chip key={id} label={categoryLabel(id)} selected={value.categoryId === id} onPress={() => set("categoryId", id)} />)}</View>
    <View style={s.dates}><DateInput label={t("From date")} value={value.from ?? ""} onChange={text => set("from", text.trim() || null)} /><DateInput label={t("To date")} value={value.to ?? ""} onChange={text => set("to", text.trim() || null)} /></View>
    <AppText variant="label">{t("Sort")}</AppText><View style={s.row}>{SORTS.map(sort => <Chip key={sort} label={t(SORT_LABEL[sort])} selected={value.sort === sort} onPress={() => set("sort", sort)} />)}</View>
  </View>;
}
function DateInput({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) { const theme = useTheme(); const s = useThemedStyles(styles); return <View style={s.grow}><AppText variant="label">{label}</AppText><TextInput value={value} onChangeText={onChange} placeholder="YYYY-MM-DD" placeholderTextColor={theme.colors.placeholder} style={s.input} /></View>; }
const styles = (t: Theme) => StyleSheet.create({ stack: { gap: t.space.md, paddingBottom: t.space.md }, row: { flexDirection: "row", flexWrap: "wrap", gap: t.space.sm }, dates: { flexDirection: "row", gap: t.space.md }, grow: { flex: 1, gap: t.space.xs }, input: { ...t.type.body, minHeight: 46, borderWidth: 1, borderColor: t.colors.inputBorder, color: t.colors.foreground, backgroundColor: t.colors.card, borderRadius: t.radius.md, paddingHorizontal: t.space.md } });
