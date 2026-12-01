import React, { useMemo, useState } from "react";
import { ScrollView, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useThemedStyles, useTheme, type Theme } from "../../hooks/use-theme";
import { expenseToTransaction, expensesView } from "../../lib/finance-expense-adapter";
import { useFinance } from "../../lib/finance-context";
import type { FinanceTransaction } from "../../lib/finance-model";
import { parseExpense, type ExpenseParseResult } from "../../lib/expense-parse";
import { generateExpenseId } from "../../lib/expenses";
import { dateLabel, shiftMonth } from "../../lib/expenses-view";
import { useLanguage } from "../../lib/language";
import { formatMoney, type Currency } from "../../lib/money";
import { dateKey } from "../../lib/planner";
import { useSettings } from "../../lib/settings-context";
import { AccountsSection } from "./AccountsSection";
import { BudgetsSection } from "./BudgetsSection";
import { FinanceOverview } from "./FinanceOverview";
import { TransactionEditor } from "./TransactionEditor";
import { TransactionList } from "./TransactionList";
import { ReportsSection } from "./ReportsSection";
import { PageHeader } from "../menu/PageHeader";
import { AppText } from "../ui/AppText";
import { Button } from "../ui/Button";
import { Chip } from "../ui/Chip";
import { IconButton } from "../ui/IconButton";
import { Surface } from "../ui/Surface";

type Section = "overview" | "transactions" | "accounts" | "budgets" | "reports";
const SECTIONS: Section[] = ["overview", "transactions", "accounts", "budgets", "reports"];
const LABEL: Record<Section, string> = { overview: "Overview", transactions: "Transactions", accounts: "Accounts", budgets: "Budgets", reports: "Reports" };
const CATEGORY_LABELS: Record<string, string> = { food: "Food", transport: "Transport", home: "Home", shopping: "Shopping", health: "Health", fun: "Fun", other: "Other" };

export function ExpensesContent() {
  const finance = useFinance(); const { t, locale } = useLanguage(); const s = useThemedStyles(styles); const { settings } = useSettings();
  const currency = settings.expenses.currency as Currency; const today = dateKey(new Date());
  const [section, setSection] = useState<Section>("overview"); const [month, setMonth] = useState(today); const [editing, setEditing] = useState<FinanceTransaction | null | "new">(null);
  const [quick, setQuick] = useState(""); const [proposal, setProposal] = useState<Extract<ExpenseParseResult, { kind: "draft" }> | null>(null); const [quickError, setQuickError] = useState("");
  const legacy = useMemo(() => expensesView(finance.state), [finance.state]);
  const monthTitle = new Date(`${month.slice(0, 7)}-01T12:00:00`).toLocaleDateString(locale, { month: "long", year: "numeric" });
  const parseQuick = () => {
    const result = parseExpense(quick, { currency, now: new Date(), state: legacy });
    if (!result) return setQuickError(t("Enter a sentence with an amount."));
    if (result.kind === "needs-amount") return setQuickError(t("How much was it?"));
    if (result.kind === "wrong-currency") return setQuickError(t("This amount is in another currency. Change the currency first."));
    if (result.kind === "invalid-amount") return setQuickError(t("That amount is too large."));
    setQuickError(""); setProposal(result);
  };
  const saveProposal = async () => {
    if (!proposal) return;
    const stamp = new Date().toISOString(); const active = finance.accounts.filter(account => !account.archived); const accountId = active.length === 1 ? active[0].id : null;
    const expense = { id: generateExpenseId(), amount: proposal.amount, date: proposal.date, category: proposal.category, note: proposal.note, createdAt: stamp };
    const result = await finance.addTransaction(expenseToTransaction(expense, accountId), { allowUnassigned: accountId === null });
    if (result.ok) { setProposal(null); setQuick(""); setMonth(proposal.date); setSection("transactions"); } else setQuickError(t("Could not save the expense. Please try again."));
  };
  const header = <><PageHeader title={t("Expenses")} /><View style={s.chips}>{SECTIONS.map(item => <Chip key={item} label={t(LABEL[item])} selected={section === item} onPress={() => setSection(item)} />)}</View><View style={s.monthRow}><IconButton icon="chevron-back" label={t("Previous month")} onPress={() => setMonth(value => shiftMonth(value, -1))} /><AppText variant="title" style={s.monthTitle}>{monthTitle}</AppText><IconButton icon="chevron-forward" label={t("Next month")} onPress={() => setMonth(value => shiftMonth(value, 1))} /></View></>;
  const editor = editing !== null ? <TransactionEditor transaction={editing === "new" ? null : editing} currency={currency} onClose={() => setEditing(null)} /> : null;
  if (section === "transactions") return <SafeAreaView edges={["top", "bottom", "left", "right"]} style={s.root}><TransactionList month={month} currency={currency} onEdit={setEditing} onAdd={() => setEditing("new")} header={header} />{editor}</SafeAreaView>;
  return <SafeAreaView edges={["top", "bottom", "left", "right"]} style={s.root}><ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
    {header}
    {section === "overview" && <><FinanceOverview state={finance.state} month={month} currency={currency} /><QuickExpense value={quick} setValue={setQuick} proposal={proposal} setProposal={setProposal} error={quickError} clearError={() => setQuickError("")} parse={parseQuick} save={saveProposal} currency={currency} today={today} /></>}
    {section === "accounts" && <AccountsSection currency={currency} />}
    {section === "budgets" && <BudgetsSection month={month} currency={currency} />}
    {section === "reports" && <ReportsSection currency={currency} />}
    {finance.locked && <AppText tone="danger">{t("Expenses could not be loaded, so they cannot be changed now. Try reopening the app.")}</AppText>}
  </ScrollView>{editor}</SafeAreaView>;
}

function QuickExpense({ value, setValue, proposal, setProposal, error, clearError, parse, save, currency, today }: { value: string; setValue: (v: string) => void; proposal: Extract<ExpenseParseResult, { kind: "draft" }> | null; setProposal: (v: Extract<ExpenseParseResult, { kind: "draft" }> | null) => void; error: string; clearError: () => void; parse: () => void; save: () => Promise<void>; currency: Currency; today: string }) {
  const { t, locale } = useLanguage(); const theme = useTheme(); const s = useThemedStyles(styles);
  return <Surface style={s.card}><AppText variant="subtitle">{t("Add an expense")}</AppText><TextInput value={value} onChangeText={text => { setValue(text); setProposal(null); clearError(); }} onSubmitEditing={parse} placeholder={t("Lunch 45k, taxi 120k #transport")} placeholderTextColor={theme.colors.placeholder} style={s.input} returnKeyType="done" />
    {proposal && <View style={s.card}><AppText weight="bold">{formatMoney(proposal.amount, currency, locale)} · {t(CATEGORY_LABELS[proposal.category] ?? "Other")}</AppText><AppText variant="caption" tone="muted">{dateLabel(proposal.date, locale, today)}{proposal.note ? ` · ${proposal.note}` : ""}</AppText><View style={s.actions}><Button label={t("Record")} onPress={() => void save()} /><Button label={t("Cancel")} variant="ghost" onPress={() => setProposal(null)} /></View></View>}
    {error ? <AppText tone="danger">{error}</AppText> : null}{!proposal && <Button label={t("Record")} onPress={parse} disabled={!value.trim()} />}
  </Surface>;
}
const styles = (t: Theme) => StyleSheet.create({ root: { flex: 1, backgroundColor: t.colors.background }, content: { padding: t.gutter, paddingBottom: t.space.xxxl, gap: t.space.lg }, chips: { flexDirection: "row", flexWrap: "wrap", gap: t.space.sm }, monthRow: { flexDirection: "row", alignItems: "center", gap: t.space.sm }, monthTitle: { flex: 1, textAlign: "center" }, card: { gap: t.space.md }, input: { ...t.type.body, minHeight: 50, borderWidth: 1, borderColor: t.colors.inputBorder, color: t.colors.foreground, backgroundColor: t.colors.card, borderRadius: t.radius.md, paddingHorizontal: t.space.md }, actions: { flexDirection: "row", gap: t.space.sm } });
