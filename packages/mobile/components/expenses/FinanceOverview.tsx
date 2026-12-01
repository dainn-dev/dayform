import React from "react";
import { StyleSheet, View } from "react-native";
import { useThemedStyles, type Theme } from "../../hooks/use-theme";
import type { FinanceStateV2 } from "../../lib/finance-model";
import { financeReport } from "../../lib/finance-report";
import { useLanguage } from "../../lib/language";
import { formatMoney, type Currency } from "../../lib/money";
import { AppText } from "../ui/AppText";
import { Surface } from "../ui/Surface";

type Props = { state: FinanceStateV2; month: string; currency: Currency };

export function FinanceOverview({ state, month, currency }: Props) {
  const { t, locale } = useLanguage();
  const s = useThemedStyles(styles);
  const yearMonth = month.slice(0, 7);
  const lastDay = new Date(Number(yearMonth.slice(0, 4)), Number(yearMonth.slice(5, 7)), 0).getDate();
  const view = financeReport(state, { from: `${yearMonth}-01`, to: `${yearMonth}-${String(lastDay).padStart(2, "0")}` }, { includeRecent: 5 });
  return <View style={s.stack}>
    <Surface style={s.card}>
      <Stat label={t("Income this month")} value={view.income === null ? t("Balance unavailable") : formatMoney(view.income, currency, locale)} />
      <Stat label={t("Spent this month")} value={view.expense === null ? t("Balance unavailable") : formatMoney(view.expense, currency, locale)} />
      <Stat label={t("Net cash flow")} value={view.net === null ? t("Balance unavailable") : formatMoney(Math.abs(view.net), currency, locale)} prefix={view.net !== null && view.net < 0 ? "−" : "+"} />
    </Surface>
    <Surface style={s.card}>
      <AppText variant="title">{t("Accounts")}</AppText>
      <AppText tone="muted">{state.accounts.length === 0 ? t("Add an account before recording income or transfers.") : `${state.accounts.filter(account => !account.archived).length} ${t("active accounts")}`}</AppText>
      {state.transactions.some(row => row.type !== "transfer" && row.accountId === null) && <AppText tone="muted">{t("Some older transactions are not assigned to an account. Edit them to include them in account balances.")}</AppText>}
    </Surface>
  </View>;
}

function Stat({ label, value, prefix = "" }: { label: string; value: string; prefix?: string }) {
  const s = useThemedStyles(styles);
  return <View style={s.stat}><AppText variant="caption" tone="muted">{label}</AppText><AppText variant="title">{prefix}{value}</AppText></View>;
}

const styles = (t: Theme) => StyleSheet.create({ stack: { gap: t.space.lg }, card: { gap: t.space.md }, stat: { gap: t.space.xs } });
