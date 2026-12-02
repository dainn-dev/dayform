import React, { useMemo, useState } from "react";
import { FlatList, Pressable, StyleSheet, TextInput, View } from "react-native";
import { useThemedStyles, useTheme, type Theme } from "../../hooks/use-theme";
import { useFinance } from "../../lib/finance-context";
import type { FinanceTransaction } from "../../lib/finance-model";
import { categoryLabelKey } from "../../lib/finance-display";
import { activeFilterCount, filterSummary } from "../../lib/finance-filter-summary";
import { queryTransactions, type FinanceTransactionQuery } from "../../lib/finance-query";
import { transactionDisplay } from "../../lib/finance-view";
import { dateLabel } from "../../lib/expenses-view";
import { useLanguage } from "../../lib/language";
import { formatMoney, type Currency } from "../../lib/money";
import { IconButton } from "../ui/IconButton";
import { TransactionFilterSheet } from "./TransactionFilterSheet";
import { AppText } from "../ui/AppText";
import { Button } from "../ui/Button";
import { Surface } from "../ui/Surface";

type Props = { month: string; currency: Currency; onEdit: (row: FinanceTransaction) => void; onAdd: () => void; header: React.ReactNode };
const monthEnd = (month: string): string => `${month.slice(0, 7)}-${String(new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate()).padStart(2, "0")}`;
const initialQuery = (month: string): FinanceTransactionQuery => ({ text: "", from: `${month.slice(0, 7)}-01`, to: monthEnd(month), type: null, categoryId: null, sort: "date-newest" });
const TYPE_LABEL = { expense: "Expense", income: "Income" } as const;
const SORT_LABEL = { "date-newest": "Newest", "date-oldest": "Oldest", "amount-high": "Highest amount", "amount-low": "Lowest amount" } as const;

export function TransactionList({ month, currency, onEdit, onAdd, header }: Props) {
  const finance = useFinance(); const { t, locale } = useLanguage(); const theme = useTheme(); const s = useThemedStyles(styles);
  const [query, setQuery] = useState(() => initialQuery(month)); const [sheet, setSheet] = useState(false);
  const effective = query.from?.slice(0, 7) === month.slice(0, 7) || query.to?.slice(0, 7) === month.slice(0, 7) ? query : initialQuery(month);
  const rows = useMemo(() => queryTransactions(finance.transactions, effective), [finance.transactions, effective]);
  const count = activeFilterCount(effective, month);
  const summary = filterSummary(effective, month).map(item => item.kind === "type" ? t(TYPE_LABEL[item.value as keyof typeof TYPE_LABEL]) : item.kind === "sort" ? t(SORT_LABEL[item.value as keyof typeof SORT_LABEL]) : item.kind === "category" ? (finance.categories.find(category => category.id === item.value)?.name ?? t(categoryLabelKey(item.value))) : item.value).join(" · ");
  const renderItem = ({ item, index }: { item: FinanceTransaction; index: number }) => {
    const display = transactionDisplay(item); const label = item.note || item.merchant || t(item.type === "income" ? "Income" : "Expense"); const signed = display.sign < 0 ? "−" : "+";
    const dayHeader = index === 0 || rows[index - 1].date !== item.date;
    return <View style={s.item}>{dayHeader && <AppText variant="subtitle">{dateLabel(item.date, locale, "")}</AppText>}<Surface style={s.card}><Pressable onPress={() => onEdit(item)} accessibilityRole="button" style={s.row}><View style={s.title}><AppText weight="bold" numberOfLines={1}>{label}</AppText><AppText variant="caption" tone="muted" numberOfLines={1}>{finance.categories.find(category => category.id === item.categoryId)?.name ?? t(categoryLabelKey(item.categoryId ?? "other"))}</AppText></View><AppText>{signed}{formatMoney(item.amount, currency, locale)}</AppText></Pressable></Surface></View>;
  };
  return <><FlatList data={rows} keyExtractor={item => item.id} renderItem={renderItem} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled"
    ListHeaderComponent={<View style={s.header}>{header}
      <View style={s.tools}><TextInput value={effective.text} onChangeText={text => setQuery({ ...effective, text })} placeholder={t("Search transactions")} placeholderTextColor={theme.colors.placeholder} style={s.search} returnKeyType="search" />
        <Button label={count > 0 ? `${t("Filters")} (${count})` : t("Filters")} icon="options-outline" variant={count > 0 ? "primary" : "secondary"} onPress={() => setSheet(true)} />
        <IconButton icon="add" label={t("New transaction")} tone="primary" onPress={onAdd} disabled={finance.locked} /></View>
      {summary !== "" && <AppText variant="caption" tone="muted" numberOfLines={2}>{summary}</AppText>}</View>}
    ListEmptyComponent={<Surface><AppText tone="muted">{t("No transactions match these filters.")}</AppText></Surface>} />
    <TransactionFilterSheet visible={sheet} value={effective} rows={rows} currency={currency} scope={`${effective.from ?? "…"} — ${effective.to ?? "…"}`} onClose={() => setSheet(false)} onApply={setQuery} onClear={() => setQuery(initialQuery(month))} /></>;
}
const styles = (t: Theme) => StyleSheet.create({ content: { padding: t.gutter, paddingBottom: t.space.xxxl, gap: t.space.sm }, item: { gap: t.space.sm }, header: { gap: t.space.md, marginBottom: t.space.sm }, card: { padding: t.space.md }, row: { flexDirection: "row", alignItems: "center", gap: t.space.md }, title: { flex: 1, gap: t.space.xs }, tools: { flexDirection: "row", alignItems: "center", gap: t.space.sm }, search: { ...t.type.body, flex: 1, minHeight: 44, borderWidth: 1, borderColor: t.colors.inputBorder, color: t.colors.foreground, backgroundColor: t.colors.card, borderRadius: t.radius.md, paddingHorizontal: t.space.md } });
