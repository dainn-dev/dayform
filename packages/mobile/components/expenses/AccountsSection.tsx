import React, { useState } from "react";
import { Alert, Modal, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useThemedStyles, useTheme, type Theme } from "../../hooks/use-theme";
import { useFinance } from "../../lib/finance-context";
import type { FinanceAccount } from "../../lib/finance-model";
import { useLanguage } from "../../lib/language";
import { formatMoney, majorToMinor, type Currency } from "../../lib/money";
import { AppText } from "../ui/AppText";
import { Button } from "../ui/Button";
import { Chip } from "../ui/Chip";
import { IconButton } from "../ui/IconButton";
import { Surface } from "../ui/Surface";

type Props = { currency: Currency };

export function AccountsSection({ currency }: Props) {
  const finance = useFinance(); const { t, locale } = useLanguage(); const s = useThemedStyles(styles);
  const [editing, setEditing] = useState<FinanceAccount | null | "new">(null);
  return <View style={s.stack}>
    {finance.accounts.length === 0 ? <Surface><AppText tone="muted">{t("No accounts yet. Add cash, a bank account or an e-wallet.")}</AppText></Surface> : finance.accounts.map(account => {
      const balance = finance.balances.find(row => row.accountId === account.id)?.balance;
      return <Surface key={account.id} style={s.card}><View style={s.row}><View style={s.grow}><AppText variant="subtitle">{account.name}</AppText><AppText variant="caption" tone="muted">{t(account.archived ? "Archived" : accountTypeLabel(account.type))}</AppText></View><AppText weight="bold">{balance === null || balance === undefined ? t("Balance unavailable") : formatMoney(Math.abs(balance), currency, locale)}</AppText></View><Button label={t("Edit")} variant="ghost" onPress={() => setEditing(account)} /></Surface>;
    })}
    <Button label={t("New account")} icon="add" onPress={() => setEditing("new")} block />
    {editing !== null && <AccountEditor account={editing === "new" ? null : editing} currency={currency} onClose={() => setEditing(null)} />}
  </View>;
}

function accountTypeLabel(type: FinanceAccount["type"]): string {
  return type === "cash" ? "Cash" : type === "bank" ? "Bank account" : type === "wallet" ? "E-wallet" : type === "savings" ? "Savings account" : "Other";
}

function AccountEditor({ account, currency, onClose }: { account: FinanceAccount | null; currency: Currency; onClose: () => void }) {
  const finance = useFinance(); const { t } = useLanguage(); const theme = useTheme(); const s = useThemedStyles(styles);
  const [name, setName] = useState(account?.name ?? ""); const [type, setType] = useState<FinanceAccount["type"]>(account?.type ?? "cash"); const [opening, setOpening] = useState(account ? String(account.openingBalance) : "0"); const [error, setError] = useState("");
  const save = async () => {
    const amount = account ? account.openingBalance : majorToMinor(opening, currency);
    if (amount === null) return setError(t("Enter a valid opening balance."));
    const result = account ? await finance.updateAccount(account.id, { name, type }) : await finance.addAccount({ name, type, openingBalance: amount });
    if (result.ok) onClose(); else setError(t("Could not save the account. Please try again."));
  };
  const archive = () => account && Alert.alert(t("Archive this account?"), t("Its history will stay visible."), [{ text: t("Cancel"), style: "cancel" }, { text: t("Archive"), style: "destructive", onPress: () => void finance.archiveAccount(account.id).then(result => result.ok && onClose()) }]);
  const types: FinanceAccount["type"][] = ["cash", "bank", "wallet", "savings", "other"];
  return <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}><SafeAreaView style={s.root}><ScrollView contentContainerStyle={s.modal}>
    <View style={s.row}><AppText variant="headline" style={s.grow}>{t(account ? "Edit account" : "New account")}</AppText><IconButton icon="close" label={t("Close")} onPress={onClose} /></View>
    <AppText variant="label">{t("Name")}</AppText><TextInput value={name} onChangeText={setName} placeholder={t("Cash")} placeholderTextColor={theme.colors.placeholder} style={s.input} />
    <AppText variant="label">{t("Account type")}</AppText><View style={s.chips}>{types.map(item => <Chip key={item} label={t(accountTypeLabel(item))} selected={type === item} onPress={() => setType(item)} />)}</View>
    {!account && <><AppText variant="label">{t("Opening balance")}</AppText><TextInput value={opening} onChangeText={setOpening} keyboardType="decimal-pad" placeholder="0" placeholderTextColor={theme.colors.placeholder} style={s.input} /></>}
    {error ? <AppText tone="danger">{error}</AppText> : null}<Button label={t("Save")} onPress={() => void save()} block />
    {account && !account.archived && <Button label={t("Archive")} variant="danger" onPress={archive} block />}
  </ScrollView></SafeAreaView></Modal>;
}

const styles = (t: Theme) => StyleSheet.create({ root: { flex: 1, backgroundColor: t.colors.background }, stack: { gap: t.space.md }, card: { gap: t.space.sm }, row: { flexDirection: "row", alignItems: "center", gap: t.space.md }, grow: { flex: 1 }, modal: { padding: t.gutter, gap: t.space.md, paddingBottom: t.space.xxxl }, input: { ...t.type.body, minHeight: 50, borderWidth: 1, borderColor: t.colors.inputBorder, color: t.colors.foreground, backgroundColor: t.colors.card, borderRadius: t.radius.md, paddingHorizontal: t.space.md }, chips: { flexDirection: "row", flexWrap: "wrap", gap: t.space.sm } });
