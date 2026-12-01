import React, { useState } from "react";
import { StyleSheet, View } from "react-native";
import { useThemedStyles, type Theme } from "../../hooks/use-theme";
import { financeRange, financeReport, type FinanceRange, type ReportPreset } from "../../lib/finance-report";
import { useFinance } from "../../lib/finance-context";
import { transactionDisplay } from "../../lib/finance-view";
import { useLanguage } from "../../lib/language";
import { formatMoney, type Currency } from "../../lib/money";
import { AppText } from "../ui/AppText";
import { Chip } from "../ui/Chip";
import { Surface } from "../ui/Surface";

const PRESETS: ReportPreset[] = ["this-month", "last-month", "last-3-months", "this-year", "custom"];
const LABELS: Readonly<Record<ReportPreset, string>> = { "this-month": "This month", "last-month": "Last month", "last-3-months": "Last 3 months", "this-year": "This year", custom: "Custom range" };
const CATEGORY_LABELS: Readonly<Record<string, string>> = { food: "Expense category: Food", transport: "Expense category: Transport", home: "Expense category: Home", shopping: "Expense category: Shopping", health: "Expense category: Health", fun: "Expense category: Fun", other: "Expense category: Other", salary: "Salary", bonus: "Bonus", freelance: "Freelance", business: "Business income", investment: "Investment income", refund: "Refund", "other-income": "Other income" };
type Props = { currency: Currency };

export function ReportsSection({ currency }: Props) {
  const finance = useFinance(); const { t, locale } = useLanguage(); const s = useThemedStyles(styles);
  const date = new Date(); const today = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  const [preset, setPreset] = useState<ReportPreset>("this-month"); const [custom, setCustom] = useState<FinanceRange>({ from: today, to: today });
  const report = financeReport(finance.state, financeRange(preset, today, custom));
  const categoryLabel = (id: string) => finance.categories.find(category => category.id === id)?.name ?? t(CATEGORY_LABELS[id] ?? "Other");
  const maxCategory = Math.max(1, ...report.categories.map(row => row.total ?? 0)); const maxTrend = Math.max(1, ...report.trend.map(row => Math.max(row.income ?? 0, row.expense ?? 0)));
  return <View style={s.stack}>
    <View style={s.chips}>{PRESETS.map(item => <Chip key={item} label={t(LABELS[item])} selected={preset === item} onPress={() => setPreset(item)} />)}</View>
    {preset === "custom" && <View style={s.custom}><AppText>{custom.from} — {custom.to}</AppText><View style={s.chips}><Chip label="−7d" onPress={() => setCustom(current => ({ ...current, from: shiftDay(current.from, -7) }))} /><Chip label="+7d" onPress={() => setCustom(current => ({ ...current, to: shiftDay(current.to, 7) }))} /></View></View>}
    <Surface style={s.card}><AppText variant="title">{t("Income vs. expense")}</AppText><Metric label={t("Income")} value={report.income} currency={currency} locale={locale} /><Metric label={t("Expense")} value={report.expense} currency={currency} locale={locale} /><Metric label={t("Net cash flow")} value={report.net} currency={currency} locale={locale} /></Surface>
    <Surface style={s.card}><AppText variant="title">{t("Expense breakdown")}</AppText>{report.categories.length === 0 ? <AppText tone="muted">{t("No spending in this period.")}</AppText> : report.categories.map(row => <View key={row.categoryId} style={s.chartRow}><View style={s.metricRow}><AppText>{categoryLabel(row.categoryId)}</AppText><AppText>{moneyOrDash(row.total, currency, locale)}</AppText></View><View style={s.track}><View style={[s.fill, { width: `${row.total === null ? 0 : Math.max(3, row.total / maxCategory * 100)}%` }]} /></View></View>)}</Surface>
    <Surface style={s.card}><AppText variant="title">{t("Spending trend")}</AppText>{report.trend.length === 0 ? <AppText tone="muted">{t("No activity in this period.")}</AppText> : report.trend.map(row => <View key={row.date} style={s.chartRow}><AppText variant="caption">{row.date}</AppText><View style={s.track}><View style={[s.fill, { width: `${Math.max(row.income ?? 0, row.expense ?? 0) / maxTrend * 100}%` }]} /></View><AppText variant="meta">{row.expense === null || row.income === null ? "—" : row.expense > 0 ? `−${formatMoney(row.expense, currency, locale)}` : `+${formatMoney(row.income, currency, locale)}`}</AppText></View>)}</Surface>
    <Surface style={s.card}><AppText variant="title">{t("Account balances")}</AppText>{report.accounts.map(item => <Metric key={item.accountId} label={finance.accounts.find(row => row.id === item.accountId)?.name ?? t("Unknown account")} value={item.balance} currency={currency} locale={locale} />)}</Surface>
    <Surface style={s.card}><AppText variant="title">{t("Top categories")}</AppText>{report.topCategories.length === 0 ? <AppText tone="muted">{t("No spending in this period.")}</AppText> : report.topCategories.map(row => <Metric key={row.categoryId} label={categoryLabel(row.categoryId)} value={row.total} currency={currency} locale={locale} />)}</Surface>
    <Surface style={s.card}><AppText variant="title">{t("Recent transactions")}</AppText>{report.recent.map(row => { const display = transactionDisplay(finance.state, row); return <View key={row.id} style={s.metricRow}><View style={s.grow}><AppText>{row.note || row.merchant || t(row.type === "transfer" ? "Transfer" : row.type === "income" ? "Income" : "Expense")}</AppText><AppText variant="caption" tone="muted">{row.date}{display.account ? ` · ${display.account}` : ""}</AppText></View><AppText>{display.sign < 0 ? "−" : display.sign > 0 ? "+" : ""}{formatMoney(row.amount, currency, locale)}</AppText></View>; })}</Surface>
  </View>;
}
function moneyOrDash(value: number | null, currency: Currency, locale: string): string { return value === null ? "—" : formatMoney(Math.abs(value), currency, locale); }
function Metric({ label, value, currency, locale }: { label: string; value: number | null; currency: Currency; locale: string }) { const s = useThemedStyles(styles); return <View style={s.metricRow}><AppText>{label}</AppText><AppText>{moneyOrDash(value, currency, locale)}</AppText></View>; }
function shiftDay(day: string, offset: number): string { const date = new Date(`${day}T12:00:00`); date.setDate(date.getDate() + offset); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`; }
const styles = (t: Theme) => StyleSheet.create({ stack: { gap: t.space.md }, card: { gap: t.space.md }, chips: { flexDirection: "row", flexWrap: "wrap", gap: t.space.sm }, custom: { gap: t.space.sm }, metricRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: t.space.md }, grow: { flex: 1 }, chartRow: { gap: t.space.xs }, track: { height: 8, backgroundColor: t.colors.track, borderRadius: t.radius.pill, overflow: "hidden" }, fill: { height: 8, backgroundColor: t.colors.primary } });
