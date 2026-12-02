import React, { useState } from "react";
import { Alert, Modal, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useThemedStyles, useTheme, type Theme } from "../../hooks/use-theme";
import { useFinance } from "../../lib/finance-context";
import { BUILTIN_INCOME_CATEGORIES, type FinanceTransaction } from "../../lib/finance-model";
import { buildTransactionFromForm } from "../../lib/finance-transaction-form";
import { BUILTIN_EXPENSE_CATEGORIES } from "../../lib/expenses";
import { useLanguage } from "../../lib/language";
import { majorToMinor, minorUnits, type Currency } from "../../lib/money";
import { dateKey } from "../../lib/planner";
import { AppText } from "../ui/AppText";
import { Button } from "../ui/Button";
import { Chip } from "../ui/Chip";
import { IconButton } from "../ui/IconButton";

type Props = { transaction: FinanceTransaction | null; currency: Currency; onClose: () => void };
const INCOME_LABELS: Readonly<Record<string, string>> = { salary: "Salary", bonus: "Bonus", freelance: "Freelance", business: "Business income", investment: "Investment income", refund: "Refund", "other-income": "Other income" };
const EXPENSE_LABELS: Readonly<Record<string, string>> = { food: "Food", transport: "Transport", home: "Home", shopping: "Shopping", health: "Health", fun: "Fun", other: "Other" };

export function TransactionEditor({ transaction, currency, onClose }: Props) {
  const finance = useFinance(); const { t } = useLanguage(); const theme = useTheme(); const s = useThemedStyles(styles);
  const initialType: "expense" | "income" = transaction?.type === "income" ? "income" : "expense";
  const [type, setType] = useState<"expense" | "income">(initialType); const [amount, setAmount] = useState(transaction ? amountForField(transaction.amount, currency) : ""); const [date, setDate] = useState(transaction?.date ?? dateKey(new Date()));
  const [categoryId, setCategoryId] = useState(transaction?.categoryId ?? (initialType === "income" ? "salary" : "other"));
  const [merchant, setMerchant] = useState(transaction?.merchant ?? ""); const [note, setNote] = useState(transaction?.note ?? ""); const [error, setError] = useState("");
  const custom = finance.categories.filter(category => category.custom && !category.archived && category.scope === type && category.name !== null);
  const categoryIds = type === "expense" ? [...BUILTIN_EXPENSE_CATEGORIES, ...custom.map(item => item.id)] : [...BUILTIN_INCOME_CATEGORIES, ...custom.map(item => item.id)];
  const categoryLabel = (id: string) => finance.categories.find(item => item.id === id)?.name ?? t((type === "income" ? INCOME_LABELS : EXPENSE_LABELS)[id] ?? "Other");
  const save = async () => {
    const value = majorToMinor(amount, currency); if (value === null) return setError(t("Enter an amount greater than zero."));
    const row = buildTransactionFromForm({ id: transaction?.id ?? newTransactionId(type), type, amount: value, date, categoryId, note, merchant }, transaction, new Date().toISOString());
    if (row === null) return setError(t("Could not save the transaction. Please check the category."));
    const result = transaction ? await finance.updateTransaction(transaction.id, row) : await finance.addTransaction(row, { allowUnassigned: true });
    if (result.ok) onClose(); else setError(t("Could not save the transaction. Please check the category."));
  };
  const remove = () => transaction && Alert.alert(t("Delete this transaction?"), "", [{ text: t("Cancel"), style: "cancel" }, { text: t("Delete"), style: "destructive", onPress: () => void finance.removeTransaction(transaction.id).then(result => result.ok && onClose()) }]);
  return <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}><SafeAreaView style={s.root}><ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
    <View style={s.row}><AppText variant="headline" style={s.grow}>{t(transaction ? "Edit transaction" : "New transaction")}</AppText><IconButton icon="close" label={t("Close")} onPress={onClose} /></View>
    {!transaction && <View style={s.chips}>{(["expense", "income"] as const).map(item => <Chip key={item} label={t(item === "expense" ? "Expense" : "Income")} selected={type === item} onPress={() => { setType(item); setCategoryId(item === "income" ? "salary" : "other"); }} />)}</View>}
    <Field label={t("Amount")} value={amount} onChange={setAmount} theme={theme} keyboard="decimal-pad" placeholder={minorUnits(currency) === 0 ? "45000" : "12.50"} /><Field label={t("Date")} value={date} onChange={setDate} theme={theme} placeholder="YYYY-MM-DD" />
    <AppText variant="label">{t("Category")}</AppText><View style={s.chips}>{categoryIds.map(id => <Chip key={id} label={categoryLabel(id)} selected={categoryId === id} onPress={() => setCategoryId(id)} />)}</View>
    <Field label={t("Merchant / payee")} value={merchant} onChange={setMerchant} theme={theme} placeholder="" /><Field label={t("Note")} value={note} onChange={setNote} theme={theme} placeholder="" />
    {error ? <AppText tone="danger">{error}</AppText> : null}<Button label={t("Save")} onPress={() => void save()} block />{transaction && <Button label={t("Delete")} variant="danger" onPress={remove} block />}
  </ScrollView></SafeAreaView></Modal>;
}

function newTransactionId(type: "expense" | "income"): string { return `${type === "expense" ? "e" : "i"}_${Math.random().toString(36).slice(2, 10).padEnd(8, "0")}`; }
function Field({ label, value, onChange, theme, placeholder, keyboard }: { label: string; value: string; onChange: (value: string) => void; theme: ReturnType<typeof useTheme>; placeholder: string; keyboard?: "decimal-pad" }) { const s = useThemedStyles(styles); return <View style={s.field}><AppText variant="label">{label}</AppText><TextInput value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={theme.colors.placeholder} keyboardType={keyboard} style={s.input} /></View>; }
function amountForField(amount: number, currency: Currency): string { return currency === "VND" ? String(amount) : `${Math.trunc(amount / 100)}.${String(amount % 100).padStart(2, "0")}`; }
const styles = (t: Theme) => StyleSheet.create({ root: { flex: 1, backgroundColor: t.colors.background }, content: { padding: t.gutter, paddingBottom: t.space.xxxl, gap: t.space.md }, row: { flexDirection: "row", alignItems: "center", gap: t.space.md }, grow: { flex: 1 }, chips: { flexDirection: "row", flexWrap: "wrap", gap: t.space.sm }, field: { gap: t.space.sm }, input: { ...t.type.body, minHeight: 50, borderWidth: 1, borderColor: t.colors.inputBorder, color: t.colors.foreground, backgroundColor: t.colors.card, borderRadius: t.radius.md, paddingHorizontal: t.space.md } });
