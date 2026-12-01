import React, { useState } from "react";
import { Alert, Modal, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useThemedStyles, useTheme, type Theme } from "../../hooks/use-theme";
import { useFinance } from "../../lib/finance-context";
import { BUILTIN_INCOME_CATEGORIES, type FinanceAccount, type FinanceTransaction, type TransactionType } from "../../lib/finance-model";
import { BUILTIN_EXPENSE_CATEGORIES } from "../../lib/expenses";
import { useLanguage } from "../../lib/language";
import { majorToMinor, minorUnits, type Currency } from "../../lib/money";
import { dateKey } from "../../lib/planner";
import { AppText } from "../ui/AppText";
import { Button } from "../ui/Button";
import { Chip } from "../ui/Chip";
import { IconButton } from "../ui/IconButton";

type Props = { transaction: FinanceTransaction | null; currency: Currency; onClose: () => void };
const TYPES: TransactionType[] = ["expense", "income", "transfer"];
const INCOME_LABELS: Readonly<Record<string, string>> = { salary: "Salary", bonus: "Bonus", freelance: "Freelance", business: "Business income", investment: "Investment income", refund: "Refund", "other-income": "Other income" };
const EXPENSE_LABELS: Readonly<Record<string, string>> = { food: "Food", transport: "Transport", home: "Home", shopping: "Shopping", health: "Health", fun: "Fun", other: "Other" };

export function TransactionEditor({ transaction, currency, onClose }: Props) {
  const finance = useFinance(); const { t } = useLanguage(); const theme = useTheme(); const s = useThemedStyles(styles);
  const active = finance.accounts.filter(account => !account.archived); const initialType = transaction?.type ?? "expense";
  const [type, setType] = useState<TransactionType>(initialType); const [amount, setAmount] = useState(transaction ? amountForField(transaction.amount, currency) : ""); const [date, setDate] = useState(transaction?.date ?? dateKey(new Date()));
  const [categoryId, setCategoryId] = useState(transaction?.categoryId ?? (initialType === "income" ? "salary" : "other")); const [accountId, setAccountId] = useState(transaction?.accountId ?? active[0]?.id ?? "");
  const [sourceId, setSourceId] = useState(transaction?.sourceAccountId ?? active[0]?.id ?? ""); const [destinationId, setDestinationId] = useState(transaction?.destinationAccountId ?? active[1]?.id ?? "");
  const [merchant, setMerchant] = useState(transaction?.merchant ?? ""); const [note, setNote] = useState(transaction?.note ?? ""); const [error, setError] = useState("");
  const custom = finance.categories.filter(category => category.custom && !category.archived && category.scope === type && category.name !== null);
  const categoryIds = type === "expense" ? [...BUILTIN_EXPENSE_CATEGORIES, ...custom.map(item => item.id)] : type === "income" ? [...BUILTIN_INCOME_CATEGORIES, ...custom.map(item => item.id)] : [];
  const categoryLabel = (id: string) => finance.categories.find(item => item.id === id)?.name ?? t((type === "income" ? INCOME_LABELS : EXPENSE_LABELS)[id] ?? "Other");
  const save = async () => {
    const value = majorToMinor(amount, currency); if (value === null) return setError(t("Enter an amount greater than zero."));
    const stamp = transaction?.createdAt ?? new Date().toISOString();
    const row: FinanceTransaction = { id: transaction?.id ?? newTransactionId(type), type, amount: value, date, categoryId: type === "transfer" ? null : categoryId, accountId: type === "transfer" ? null : accountId || null, sourceAccountId: type === "transfer" ? sourceId || null : null, destinationAccountId: type === "transfer" ? destinationId || null : null, note, merchant, createdAt: stamp, updatedAt: new Date().toISOString() };
    const result = transaction ? await finance.updateTransaction(transaction.id, row) : await finance.addTransaction(row);
    if (result.ok) onClose(); else setError(t("Could not save the transaction. Please check the account and category."));
  };
  const remove = () => transaction && Alert.alert(t("Delete this transaction?"), "", [{ text: t("Cancel"), style: "cancel" }, { text: t("Delete"), style: "destructive", onPress: () => void finance.removeTransaction(transaction.id).then(result => result.ok && onClose()) }]);
  return <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}><SafeAreaView style={s.root}><ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
    <View style={s.row}><AppText variant="headline" style={s.grow}>{t(transaction ? "Edit transaction" : "New transaction")}</AppText><IconButton icon="close" label={t("Close")} onPress={onClose} /></View>
    {!transaction && <View style={s.chips}>{TYPES.map(item => <Chip key={item} label={t(typeLabel(item))} selected={type === item} onPress={() => { setType(item); setCategoryId(item === "income" ? "salary" : "other"); }} />)}</View>}
    <Field label={t("Amount")} value={amount} onChange={setAmount} theme={theme} keyboard="decimal-pad" placeholder={minorUnits(currency) === 0 ? "45000" : "12.50"} /><Field label={t("Date")} value={date} onChange={setDate} theme={theme} placeholder="YYYY-MM-DD" />
    {type !== "transfer" ? <><AppText variant="label">{t("Category")}</AppText><View style={s.chips}>{categoryIds.map(id => <Chip key={id} label={categoryLabel(id)} selected={categoryId === id} onPress={() => setCategoryId(id)} />)}</View><AccountPicker label={t("Account")} accounts={active} value={accountId} setValue={setAccountId} /></> : <><AccountPicker label={t("From account")} accounts={active} value={sourceId} setValue={setSourceId} /><AccountPicker label={t("To account")} accounts={active} value={destinationId} setValue={setDestinationId} /></>}
    <Field label={t("Merchant / payee")} value={merchant} onChange={setMerchant} theme={theme} placeholder="" /><Field label={t("Note")} value={note} onChange={setNote} theme={theme} placeholder="" />
    {error ? <AppText tone="danger">{error}</AppText> : null}<Button label={t("Save")} onPress={() => void save()} block />{transaction && <Button label={t("Delete")} variant="danger" onPress={remove} block />}
  </ScrollView></SafeAreaView></Modal>;
}

const typeLabel = (type: TransactionType) => type === "expense" ? "Expense" : type === "income" ? "Income" : "Transfer";
function newTransactionId(type: TransactionType): string { return `${type === "expense" ? "e" : type === "income" ? "i" : "t"}_${Math.random().toString(36).slice(2, 10).padEnd(8, "0")}`; }
function AccountPicker({ label, accounts, value, setValue }: { label: string; accounts: FinanceAccount[]; value: string; setValue: (id: string) => void }) { const s = useThemedStyles(styles); const { t } = useLanguage(); return <><AppText variant="label">{label}</AppText>{accounts.length === 0 ? <AppText tone="danger">{t("Add an active account first.")}</AppText> : <View style={s.chips}>{accounts.map(account => <Chip key={account.id} label={account.name} selected={value === account.id} onPress={() => setValue(account.id)} />)}</View>}</>; }
function Field({ label, value, onChange, theme, placeholder, keyboard }: { label: string; value: string; onChange: (value: string) => void; theme: ReturnType<typeof useTheme>; placeholder: string; keyboard?: "decimal-pad" }) { const s = useThemedStyles(styles); return <View style={s.field}><AppText variant="label">{label}</AppText><TextInput value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={theme.colors.placeholder} keyboardType={keyboard} style={s.input} /></View>; }
function amountForField(amount: number, currency: Currency): string { return currency === "VND" ? String(amount) : `${Math.trunc(amount / 100)}.${String(amount % 100).padStart(2, "0")}`; }
const styles = (t: Theme) => StyleSheet.create({ root: { flex: 1, backgroundColor: t.colors.background }, content: { padding: t.gutter, paddingBottom: t.space.xxxl, gap: t.space.md }, row: { flexDirection: "row", alignItems: "center", gap: t.space.md }, grow: { flex: 1 }, chips: { flexDirection: "row", flexWrap: "wrap", gap: t.space.sm }, field: { gap: t.space.sm }, input: { ...t.type.body, minHeight: 50, borderWidth: 1, borderColor: t.colors.inputBorder, color: t.colors.foreground, backgroundColor: t.colors.card, borderRadius: t.radius.md, paddingHorizontal: t.space.md } });
