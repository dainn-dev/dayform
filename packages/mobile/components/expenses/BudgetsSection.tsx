import React, { useState } from "react";
import { Alert, Modal, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useThemedStyles, useTheme, type Theme } from "../../hooks/use-theme";
import { budgetStatus } from "../../lib/finance-budget";
import { useFinance } from "../../lib/finance-context";
import type { FinanceBudget } from "../../lib/finance-model";
import { useLanguage } from "../../lib/language";
import { formatMoney, majorToMinor, type Currency } from "../../lib/money";
import { AppText } from "../ui/AppText";
import { Button } from "../ui/Button";
import { Chip } from "../ui/Chip";
import { IconButton } from "../ui/IconButton";
import { Surface } from "../ui/Surface";

type Props = { month: string; currency: Currency };
const BUILTIN_LABELS: Readonly<Record<string, string>> = { food: "Expense category: Food", transport: "Expense category: Transport", home: "Expense category: Home", shopping: "Expense category: Shopping", health: "Expense category: Health", fun: "Expense category: Fun", other: "Expense category: Other" };

export function BudgetsSection({ month, currency }: Props) {
  const finance = useFinance(); const { t, locale } = useLanguage(); const s = useThemedStyles(styles); const [editing, setEditing] = useState<FinanceBudget | null | "new">(null);
  const budgets = finance.state.budgets.filter(budget => budget.month === month.slice(0, 7));
  const label = (id: string) => finance.categories.find(category => category.id === id)?.name ?? t(BUILTIN_LABELS[id] ?? "Other");
  return <View style={s.stack}>
    {budgets.length === 0 ? <Surface><AppText tone="muted">{t("No budgets for this month yet.")}</AppText></Surface> : budgets.map(budget => {
      const status = budgetStatus(finance.state, budget);
      const percent = status.utilization === null ? null : Math.min(100, Math.round(status.utilization * 100));
      const { spent, remaining } = status;
      return <Surface key={budget.id} style={s.card}><View style={s.row}><AppText variant="subtitle" style={s.grow}>{label(budget.categoryId)}</AppText><AppText>{percent === null ? "—" : `${percent}%`}</AppText></View>
        <View style={s.track}><View style={[s.fill, { width: `${percent ?? 0}%` }]} /></View><AppText>{spent === null ? "—" : formatMoney(spent, currency, locale)} / {formatMoney(budget.limit, currency, locale)}</AppText>
        <AppText variant="caption" tone={remaining !== null && remaining < 0 ? "danger" : "muted"}>{remaining === null ? t("Balance unavailable") : remaining < 0 ? `${formatMoney(Math.abs(remaining), currency, locale)} ${t("over budget")}` : `${formatMoney(remaining, currency, locale)} ${t("remaining")}`}</AppText>
        {status.crossed.length > 0 && <View style={s.notice}><AppText tone="danger">{t(status.crossed.includes(100) ? "Budget reached 100%." : "Budget reached 80%.")}</AppText><Button label={t("Dismiss")} variant="ghost" onPress={() => void finance.acknowledgeBudgetThresholds(budget.id)} /></View>}
        <View style={s.row}><Button label={t("Edit")} variant="ghost" onPress={() => setEditing(budget)} /><Button label={t("Delete")} variant="danger" onPress={() => Alert.alert(t("Delete this budget?"), "", [{ text: t("Cancel"), style: "cancel" }, { text: t("Delete"), style: "destructive", onPress: () => void finance.removeBudget(budget.id) }])} /></View>
      </Surface>;
    })}
    <Button label={t("New budget")} icon="add" onPress={() => setEditing("new")} block />
    {editing !== null && <BudgetEditor budget={editing === "new" ? null : editing} month={month} currency={currency} onClose={() => setEditing(null)} />}
  </View>;
}

function BudgetEditor({ budget, month, currency, onClose }: { budget: FinanceBudget | null; month: string; currency: Currency; onClose: () => void }) {
  const finance = useFinance(); const { t } = useLanguage(); const theme = useTheme(); const s = useThemedStyles(styles);
  const [categoryId, setCategoryId] = useState(budget?.categoryId ?? "food"); const [limit, setLimit] = useState(budget ? amountForField(budget.limit, currency) : ""); const [error, setError] = useState("");
  const categories = ["food", "transport", "home", "shopping", "health", "fun", "other", ...finance.categories.filter(item => item.scope === "expense" && !item.archived).map(item => item.id)];
  const label = (id: string) => finance.categories.find(category => category.id === id)?.name ?? t(BUILTIN_LABELS[id] ?? "Other");
  const save = async () => {
    const amount = majorToMinor(limit, currency); if (amount === null) return setError(t("Enter an amount greater than zero."));
    const result = await finance.setBudget({ categoryId, month: month.slice(0, 7), limit: amount });
    if (result.ok) onClose(); else setError(t("Could not save the budget. Please check the category and limit."));
  };
  return <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}><SafeAreaView style={s.root}><ScrollView contentContainerStyle={s.modal}>
    <View style={s.row}><AppText variant="headline" style={s.grow}>{t(budget ? "Edit budget" : "New budget")}</AppText><IconButton icon="close" label={t("Close")} onPress={onClose} /></View>
    <AppText variant="label">{t("Category")}</AppText><View style={s.chips}>{categories.map(id => <Chip key={id} label={label(id)} selected={categoryId === id} onPress={() => setCategoryId(id)} />)}</View>
    <AppText variant="label">{t("Monthly limit")}</AppText><TextInput value={limit} onChangeText={setLimit} keyboardType="decimal-pad" placeholder={currency === "VND" ? "1000000" : "100.00"} placeholderTextColor={theme.colors.placeholder} style={s.input} />
    {error ? <AppText tone="danger">{error}</AppText> : null}<Button label={t("Save")} onPress={() => void save()} block />
  </ScrollView></SafeAreaView></Modal>;
}

function amountForField(amount: number, currency: Currency): string { return currency === "VND" ? String(amount) : `${Math.trunc(amount / 100)}.${String(amount % 100).padStart(2, "0")}`; }
const styles = (t: Theme) => StyleSheet.create({ root: { flex: 1, backgroundColor: t.colors.background }, stack: { gap: t.space.md }, card: { gap: t.space.md }, row: { flexDirection: "row", alignItems: "center", gap: t.space.md }, grow: { flex: 1 }, track: { height: 8, backgroundColor: t.colors.track, borderRadius: t.radius.pill, overflow: "hidden" }, fill: { height: 8, backgroundColor: t.colors.primary }, notice: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" }, modal: { padding: t.gutter, gap: t.space.md, paddingBottom: t.space.xxxl }, chips: { flexDirection: "row", flexWrap: "wrap", gap: t.space.sm }, input: { ...t.type.body, minHeight: 50, borderWidth: 1, borderColor: t.colors.inputBorder, color: t.colors.foreground, backgroundColor: t.colors.card, borderRadius: t.radius.md, paddingHorizontal: t.space.md } });
