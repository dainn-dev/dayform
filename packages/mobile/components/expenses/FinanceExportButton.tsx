import React, { useState } from "react";
import { financeTransactionsToCsv } from "../../lib/finance-csv";
import { exportFinanceCsv, type CsvExportResult } from "../../lib/finance-csv-expo";
import { useFinance } from "../../lib/finance-context";
import type { FinanceTransaction } from "../../lib/finance-model";
import { useLanguage } from "../../lib/language";
import type { Currency } from "../../lib/money";
import { AppText } from "../ui/AppText";
import { Button } from "../ui/Button";

type Props = { rows: readonly FinanceTransaction[]; currency: Currency; scope: string };
export function FinanceExportButton({ rows, currency, scope }: Props) {
  const finance = useFinance(); const { t } = useLanguage(); const [message, setMessage] = useState(""); const [busy, setBusy] = useState(false);
  const run = async () => {
    if (rows.length === 0) return setMessage(t("There are no transactions to export."));
    setBusy(true); setMessage("");
    const csv = financeTransactionsToCsv(finance.state, rows, { currency, expense: t("Expense"), income: t("Income"), unknown: t("Unknown"), archived: t("Archived") });
    const result = await exportFinanceCsv(csv); setBusy(false); setMessage(result.ok ? t("CSV exported") : t(errorKey(result)));
  };
  return <><AppText variant="caption" tone="muted">{t("Export scope")}: {scope} · {rows.length}</AppText><Button label={t("Export CSV")} icon="download-outline" variant="secondary" onPress={() => void run()} disabled={busy} />{message ? <AppText variant="caption" tone={message === t("CSV exported") ? "muted" : "danger"} accessibilityLiveRegion="polite">{message}</AppText> : null}</>;
}
function errorKey(result: Exclude<CsvExportResult, { ok: true }>): string {
  return result.reason === "sharing-unavailable" ? "Sharing is not available on this device." : result.reason === "share-failed" ? "Could not share the CSV file." : result.reason === "unsupported-platform" ? "CSV export is not supported on this platform." : result.reason === "empty" ? "There are no transactions to export." : "Could not create the CSV file.";
}
