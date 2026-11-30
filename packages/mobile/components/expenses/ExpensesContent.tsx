import React, { useMemo, useState } from "react";
import { Alert, Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { PageHeader } from "../menu/PageHeader";
import { AppText } from "../ui/AppText";
import { Button } from "../ui/Button";
import { Chip } from "../ui/Chip";
import { IconButton } from "../ui/IconButton";
import { Surface } from "../ui/Surface";
import { useThemedStyles, useTheme, type Theme } from "../../hooks/use-theme";
import { useExpenses } from "../../lib/expenses-context";
import { BUILTIN_EXPENSE_CATEGORIES, generateExpenseId, type Expense, type ExpensesState } from "../../lib/expenses";
import { parseExpense, type ExpenseParseResult } from "../../lib/expense-parse";
import { dateLabel, expenseFormToExpense, monthView, shiftMonth, validateExpenseForm, type ExpenseForm } from "../../lib/expenses-view";
import { useLanguage } from "../../lib/language";
import { formatMoney, minorUnits, type Currency } from "../../lib/money";
import { dateKey } from "../../lib/planner";
import { useSettings } from "../../lib/settings-context";
import { fillPlaceholders } from "../../lib/text-template";

const PREFIX = "Expense category: ";
/** The built-in category's words: Vietnamese from the dictionary, the plain English name otherwise. */
const builtinLabel = (id: string, t: (text: string) => string): string => {
  const key = CATEGORY_LABELS[id] ?? `${PREFIX}Other`;
  const text = t(key);
  return text === key ? key.slice(PREFIX.length) : text;
};
const CATEGORY_LABELS: Record<string, string> = { food: "Expense category: Food", transport: "Expense category: Transport", home: "Expense category: Home", shopping: "Expense category: Shopping", health: "Expense category: Health", fun: "Expense category: Fun", other: "Expense category: Other" };

export function ExpensesContent() {
  const { t, locale } = useLanguage();
  const theme = useTheme();
  const s = useThemedStyles(makeStyles);
  const expenses = useExpenses();
  const { settings, update: updateSettings } = useSettings();
  const currency = settings.expenses.currency as Currency;
  const today = dateKey(new Date());
  const [month, setMonth] = useState(today);
  const [editing, setEditing] = useState<Expense | null | "new">(null);
  const [quick, setQuick] = useState("");
  const [proposal, setProposal] = useState<Extract<ExpenseParseResult, { kind: "draft" }> | null>(null);
  const [quickError, setQuickError] = useState("");
  const state: ExpensesState = useMemo(() => ({ items: [...expenses.items], categories: [...expenses.categories] }), [expenses.items, expenses.categories]);
  const view = useMemo(() => monthView(state, month), [state, month]);
  const categoryLabel = (id: string) => state.categories.find(item => item.id === id)?.name ?? builtinLabel(id, t);
  const monthTitle = new Date(`${month.slice(0, 7)}-01T12:00:00`).toLocaleDateString(locale, { month: "long", year: "numeric" });

  const parseQuick = () => {
    const result = parseExpense(quick, { currency, now: new Date(), state });
    if (!result) return setQuickError(t("Enter a sentence with an amount."));
    if (result.kind === "needs-amount") return setQuickError(t("How much was it?"));
    if (result.kind === "wrong-currency") return setQuickError(t("This amount is in another currency. Change the currency first."));
    if (result.kind === "invalid-amount") return setQuickError(t("That amount is too large."));
    setQuickError(""); setProposal(result);
  };
  const saveProposal = async () => {
    if (!proposal) return;
    const result = await expenses.add({ id: generateExpenseId(), amount: proposal.amount, date: proposal.date, category: proposal.category, note: proposal.note, createdAt: new Date().toISOString() });
    if (result.ok) { setProposal(null); setQuick(""); setMonth(proposal.date); } else setQuickError(t("Could not save the expense. Please try again."));
  };

  return <SafeAreaView edges={["top", "bottom", "left", "right"]} style={s.root}>
    <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
      <PageHeader title={t("Expenses")} />
      <View style={s.monthRow}>
        <IconButton icon="chevron-back" label={t("Previous month")} onPress={() => setMonth(value => shiftMonth(value, -1))} />
        <AppText variant="title" style={s.monthTitle}>{monthTitle}</AppText>
        <IconButton icon="chevron-forward" label={t("Next month")} onPress={() => setMonth(value => shiftMonth(value, 1))} />
      </View>
      <Surface style={s.totalCard}>
        <AppText variant="micro" tone="muted">{t("Spent this month").toUpperCase()}</AppText>
        <AppText variant="display" style={s.total}>{formatMoney(view.total, currency, locale)}</AppText>
        <View style={s.currencyRow}>{(["VND", "USD", "EUR"] as const).map(value => <Chip key={value} label={value} selected={currency === value} onPress={() => void updateSettings({ expenses: { currency: value } })} />)}</View>
        <AppText variant="caption" tone="muted">{fillPlaceholders(t("Amounts are shown in {currency}. Changing the currency does not convert what you already wrote."), { currency })}</AppText>
      </Surface>
      <Surface style={s.quickCard}>
        <AppText variant="subtitle">{t("Add an expense")}</AppText>
        <AppText variant="caption" tone="muted">{t("Write it like you say it")}</AppText>
        <TextInput value={quick} onChangeText={value => { setQuick(value); setProposal(null); setQuickError(""); }} onSubmitEditing={parseQuick}
          placeholder={t("Lunch 45k, taxi 120k #transport")} placeholderTextColor={theme.colors.placeholder} style={s.input} returnKeyType="done" />
        {proposal && <View style={s.proposal}>
          <AppText weight="bold">{formatMoney(proposal.amount, currency, locale)} · {categoryLabel(proposal.category)}</AppText>
          <AppText variant="caption" tone="muted">{dateLabel(proposal.date, locale, today)}{proposal.note ? ` · ${proposal.note}` : ""}</AppText>
          <View style={s.actions}><Button label={t("Record")} onPress={() => void saveProposal()} /><Button label={t("Cancel")} variant="ghost" onPress={() => setProposal(null)} /></View>
        </View>}
        {quickError ? <AppText variant="meta" tone="danger">{quickError}</AppText> : null}
        {!proposal && <Button label={t("Record")} onPress={parseQuick} disabled={!quick.trim()} />}
      </Surface>
      {view.categories.length > 0 && <Surface style={s.section}>
        <AppText variant="title">{t("By category")}</AppText>
        {view.categories.map(row => <View key={row.category} style={s.categoryRow}>
          <View style={s.categoryTop}><AppText weight="bold">{categoryLabel(row.category)}</AppText><AppText>{formatMoney(row.total, currency, locale)}</AppText></View>
          <View style={s.track}><View style={[s.fill, { width: `${view.share(row.total) * 100}%` }]} /></View>
        </View>)}
      </Surface>}
      {view.empty ? <Surface style={s.section}><AppText tone="muted">{t("No expenses this month yet. Try a sentence like “lunch 45k” or “taxi 120.000đ yesterday”.")}</AppText></Surface>
        : view.days.map(group => <Surface key={group.date} style={s.section}>
          <View style={s.dayHeader}><AppText variant="subtitle">{dateLabel(group.date, locale, today)}</AppText><AppText weight="bold">{formatMoney(group.total, currency, locale)}</AppText></View>
          {group.items.map(item => <Pressable key={item.id} onPress={() => setEditing(item)} accessibilityRole="button" style={s.expenseRow}>
            <View style={s.expenseText}><AppText weight="bold" numberOfLines={1}>{item.note || categoryLabel(item.category)}</AppText><AppText variant="caption" tone="muted">{categoryLabel(item.category)}</AppText></View>
            <AppText>{formatMoney(item.amount, currency, locale)}</AppText>
          </Pressable>)}
        </Surface>)}
      <Button label={t("New expense")} icon="add" onPress={() => setEditing("new")} block />
      <AppText variant="caption" tone="muted" style={s.notice}>{t("Not included in backups yet.")}</AppText>
      {expenses.locked && <AppText variant="meta" tone="danger">{t("Expenses could not be loaded, so they cannot be changed now. Try reopening the app.")}</AppText>}
    </ScrollView>
    {editing !== null && <ExpenseEditor expense={editing === "new" ? null : editing} state={state} currency={currency} onClose={() => setEditing(null)} />}
  </SafeAreaView>;
}

type EditorProps = { expense: Expense | null; state: ExpensesState; currency: Currency; onClose: () => void };
function ExpenseEditor({ expense, state, currency, onClose }: EditorProps) {
  const { t } = useLanguage(); const theme = useTheme(); const s = useThemedStyles(makeStyles); const store = useExpenses();
  const [form, setForm] = useState<ExpenseForm>({ amount: expense ? amountForField(expense.amount, currency) : "", date: expense?.date ?? dateKey(new Date()), category: expense?.category ?? "other", note: expense?.note ?? "" });
  const [error, setError] = useState("");
  const categories = [...BUILTIN_EXPENSE_CATEGORIES, ...state.categories.map(item => item.id)];
  const label = (id: string) => state.categories.find(item => item.id === id)?.name ?? builtinLabel(id, t);
  const save = async () => {
    const problem = validateExpenseForm(form, currency);
    if (problem) { setError(t(problem === "amount" ? "Enter an amount greater than zero." : problem === "date" ? "Use a valid date: YYYY-MM-DD." : "The note is too long.")); return; }
    const built = expenseFormToExpense(form, currency, { id: expense?.id ?? generateExpenseId(), createdAt: expense?.createdAt ?? new Date().toISOString() });
    if (!built) return;
    const result = expense ? await store.update(expense.id, built) : await store.add(built);
    result.ok ? onClose() : setError(t("Could not save the expense. Please try again."));
  };
  const remove = () => Alert.alert(t("Delete this expense?"), "", [{ text: t("Cancel"), style: "cancel" }, { text: t("Delete"), style: "destructive", onPress: () => void store.remove(expense!.id).then(result => result.ok && onClose()) }]);
  return <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
    <SafeAreaView style={s.root}><ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
      <View style={s.editorTop}><AppText variant="headline">{t(expense ? "Edit expense" : "New expense")}</AppText><IconButton icon="close" label={t("Close")} onPress={onClose} /></View>
      <Field label={t("Amount")} value={form.amount} onChange={amount => setForm(current => ({ ...current, amount }))} keyboard="decimal-pad" placeholder={minorUnits(currency) === 0 ? "45000" : "12.50"} />
      <Field label={t("Date")} value={form.date} onChange={date => setForm(current => ({ ...current, date }))} placeholder="YYYY-MM-DD" />
      <AppText variant="label" style={s.fieldLabel}>{t("Category")}</AppText><View style={s.chips}>{categories.map(id => <Chip key={id} label={label(id)} selected={form.category === id} onPress={() => setForm(current => ({ ...current, category: id }))} />)}</View>
      <Field label={t("Note")} value={form.note} onChange={note => setForm(current => ({ ...current, note }))} placeholder="" />
      {error ? <AppText variant="meta" tone="danger">{error}</AppText> : null}<Button label={t("Save")} onPress={() => void save()} block />
      {expense && <Button label={t("Delete")} variant="danger" onPress={remove} block />}
    </ScrollView></SafeAreaView>
  </Modal>;
}

function amountForField(amount: number, currency: Currency): string { return currency === "VND" ? String(amount) : `${Math.trunc(amount / 100)}.${String(amount % 100).padStart(2, "0")}`; }
function Field({ label, value, onChange, placeholder, keyboard }: { label: string; value: string; onChange: (value: string) => void; placeholder: string; keyboard?: "decimal-pad" }) {
  const theme = useTheme(); const s = useThemedStyles(makeStyles);
  return <View><AppText variant="label" style={s.fieldLabel}>{label}</AppText><TextInput value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={theme.colors.placeholder} keyboardType={keyboard} style={s.input} /></View>;
}

const makeStyles = (t: Theme) => StyleSheet.create({
  root: { flex: 1, backgroundColor: t.colors.background }, content: { padding: t.gutter, paddingBottom: t.space.xxxl, gap: t.space.lg }, monthRow: { flexDirection: "row", alignItems: "center", gap: t.space.sm }, monthTitle: { flex: 1, textAlign: "center" }, totalCard: { gap: t.space.sm }, total: { marginVertical: t.space.sm },
  currencyRow: { flexDirection: "row", gap: t.space.sm, flexWrap: "wrap" }, quickCard: { gap: t.space.md }, input: { ...t.type.body, minHeight: 50, borderWidth: 1, borderColor: t.colors.inputBorder, color: t.colors.foreground, backgroundColor: t.colors.card, borderRadius: t.radius.md, paddingHorizontal: t.space.md },
  proposal: { gap: t.space.sm }, actions: { flexDirection: "row", gap: t.space.sm }, section: { gap: t.space.md }, categoryRow: { gap: 6 }, categoryTop: { flexDirection: "row", justifyContent: "space-between", gap: t.space.sm }, track: { height: 8, backgroundColor: t.colors.track, borderRadius: t.radius.pill, overflow: "hidden" }, fill: { height: 8, backgroundColor: t.colors.primary },
  dayHeader: { flexDirection: "row", justifyContent: "space-between", gap: t.space.sm }, expenseRow: { flexDirection: "row", alignItems: "center", borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.colors.border, paddingTop: t.space.md, gap: t.space.md, minHeight: 54 }, expenseText: { flex: 1 }, notice: { textAlign: "center" }, editorTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" }, fieldLabel: { marginBottom: t.space.sm }, chips: { flexDirection: "row", flexWrap: "wrap", gap: t.space.sm },
});
