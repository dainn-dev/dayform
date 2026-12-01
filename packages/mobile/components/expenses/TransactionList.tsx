import React, { useMemo, useState } from "react";
import { FlatList, Pressable, StyleSheet, View } from "react-native";
import { useThemedStyles, type Theme } from "../../hooks/use-theme";
import { useFinance } from "../../lib/finance-context";
import type { FinanceTransaction } from "../../lib/finance-model";
import { queryTransactions, type FinanceTransactionQuery } from "../../lib/finance-query";
import { transactionDisplay } from "../../lib/finance-view";
import { dateLabel } from "../../lib/expenses-view";
import { useLanguage } from "../../lib/language";
import { formatMoney, type Currency } from "../../lib/money";
import { TransactionFilters } from "./TransactionFilters";
import { FinanceExportButton } from "./FinanceExportButton";
import { AppText } from "../ui/AppText";
import { Button } from "../ui/Button";
import { Surface } from "../ui/Surface";

type Props = { month: string; currency: Currency; onEdit: (row: FinanceTransaction) => void; onAdd: () => void; header: React.ReactNode };
const initialQuery = (month: string): FinanceTransactionQuery => ({ text: "", from: `${month.slice(0, 7)}-01`, to: `${month.slice(0, 7)}-31`, type: null, accountId: null, categoryId: null, sort: "date-newest" });

export function TransactionList({ month, currency, onEdit, onAdd, header }: Props) {
  const finance = useFinance(); const { t, locale } = useLanguage(); const s = useThemedStyles(styles);
  const [query, setQuery] = useState(() => initialQuery(month));
  const effective = query.from?.slice(0, 7) === month.slice(0, 7) ? query : initialQuery(month);
  const rows = useMemo(() => queryTransactions(finance.transactions, effective), [finance.transactions, effective]);
  const renderItem = ({ item, index }: { item: FinanceTransaction; index: number }) => {
    const display = transactionDisplay(finance.state, item); const label = item.note || item.merchant || t(item.type === "income" ? "Income" : item.type === "transfer" ? "Transfer" : "Expense"); const signed = display.sign < 0 ? "−" : display.sign > 0 ? "+" : "";
    const dayHeader = index === 0 || rows[index - 1].date !== item.date;
    return <View style={s.item}>{dayHeader && <AppText variant="subtitle">{dateLabel(item.date, locale, "")}</AppText>}<Surface style={s.card}><Pressable onPress={() => onEdit(item)} accessibilityRole="button" style={s.row}><View style={s.title}><AppText weight="bold" numberOfLines={1}>{label}</AppText><AppText variant="caption" tone="muted">{display.account ? display.account : t("Unassigned account")}</AppText></View><AppText>{signed}{formatMoney(item.amount, currency, locale)}</AppText></Pressable></Surface></View>;
  };
  return <FlatList data={rows} keyExtractor={item => item.id} renderItem={renderItem} contentContainerStyle={s.content}
    ListHeaderComponent={<View style={s.header}>{header}<TransactionFilters value={effective} onChange={setQuery} /><CategoryFilter value={effective.categoryId} onChange={categoryId => setQuery({ ...effective, categoryId })} /><FinanceExportButton rows={rows} currency={currency} scope={`${effective.from ?? "…"} — ${effective.to ?? "…"}`} /><Button label={t("New transaction")} icon="add" onPress={onAdd} block /></View>}
    ListEmptyComponent={<Surface><AppText tone="muted">{t("No transactions match these filters.")}</AppText></Surface>} />;
}
function CategoryFilter({ value, onChange }: { value: string | null; onChange: (value: string | null) => void }) { const finance = useFinance(); const { t } = useLanguage(); const s = useThemedStyles(styles); const categories = ["food", "transport", "home", "shopping", "health", "fun", "other", "salary", "bonus", "freelance", "business", "investment", "refund", "other-income", ...finance.categories.map(category => category.id)]; return <View style={s.chips}><Button label={t("All categories")} variant={value === null ? "primary" : "ghost"} onPress={() => onChange(null)} />{categories.map(id => <Button key={id} label={finance.categories.find(category => category.id === id)?.name ?? t(id)} variant={value === id ? "primary" : "ghost"} onPress={() => onChange(id)} />)}</View>; }
const styles = (t: Theme) => StyleSheet.create({ content: { padding: t.gutter, paddingBottom: t.space.xxxl, gap: t.space.sm }, item: { gap: t.space.sm }, header: { gap: t.space.md, marginBottom: t.space.md }, card: { padding: t.space.md }, row: { flexDirection: "row", alignItems: "center", gap: t.space.md }, title: { flex: 1, gap: t.space.xs }, chips: { flexDirection: "row", flexWrap: "wrap", gap: t.space.xs } });
