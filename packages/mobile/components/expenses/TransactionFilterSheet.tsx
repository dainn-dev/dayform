import React, { useEffect, useState } from "react";
import { Modal, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useThemedStyles, type Theme } from "../../hooks/use-theme";
import type { FinanceTransaction } from "../../lib/finance-model";
import type { FinanceTransactionQuery } from "../../lib/finance-query";
import type { Currency } from "../../lib/money";
import { FinanceExportButton } from "./FinanceExportButton";
import { useLanguage } from "../../lib/language";
import { AppText } from "../ui/AppText";
import { Button } from "../ui/Button";
import { IconButton } from "../ui/IconButton";
import { TransactionFilters } from "./TransactionFilters";

type Props = { visible: boolean; value: FinanceTransactionQuery; rows: readonly FinanceTransaction[]; currency: Currency; scope: string; onClose: () => void; onApply: (value: FinanceTransactionQuery) => void; onClear: () => void };

/** All the list filters in one sheet, applied together, so they no longer push the transactions off the first screen. */
export function TransactionFilterSheet({ visible, value, rows, currency, scope, onClose, onApply, onClear }: Props) {
  const { t } = useLanguage(); const s = useThemedStyles(styles);
  const [draft, setDraft] = useState(value);
  useEffect(() => { if (visible) setDraft(value); }, [visible, value]);
  return <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
    <SafeAreaView style={s.root} edges={["top", "bottom", "left", "right"]}>
      <View style={s.header}><AppText variant="headline">{t("Filters")}</AppText><IconButton icon="close" label={t("Close")} onPress={onClose} /></View>
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled"><TransactionFilters value={draft} onChange={setDraft} /><FinanceExportButton rows={rows} currency={currency} scope={scope} /></ScrollView>
      <View style={s.actions}><Button label={t("Clear filters")} variant="ghost" onPress={() => { onClear(); onClose(); }} /><Button label={t("Show results")} onPress={() => { onApply(draft); onClose(); }} /></View>
    </SafeAreaView>
  </Modal>;
}

const styles = (t: Theme) => StyleSheet.create({ root: { flex: 1, backgroundColor: t.colors.background, padding: t.gutter }, header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingBottom: t.space.md }, content: { paddingVertical: t.space.md }, actions: { flexDirection: "row", justifyContent: "space-between", paddingTop: t.space.md } });
