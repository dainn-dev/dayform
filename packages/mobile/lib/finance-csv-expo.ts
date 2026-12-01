import { Platform } from "react-native";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { dateKey } from "./planner";

const CSV_PATTERN = /^dayform-transactions-.*\.csv$/;
const MIME = "text/csv";
export type CsvExportResult = { ok: true } | { ok: false; reason: "empty" | "sharing-unavailable" | "write-failed" | "share-failed" | "unsupported-platform" };

function removeQuietly(file: File): void { try { if (file.exists) file.delete(); } catch { /* Best-effort cleanup only. */ } }
export function deleteStaleFinanceCsv(): void {
  try { for (const entry of Paths.cache.list()) if (entry instanceof File && CSV_PATTERN.test(entry.name)) removeQuietly(entry); }
  catch { /* An unreadable cache must not block the next export. */ }
}

/** Writes to private cache and keeps the file until next export/start: receiving apps may read shared URIs lazily. */
export async function exportFinanceCsv(text: string, now: Date = new Date()): Promise<CsvExportResult> {
  if (Platform.OS === "web") return { ok: false, reason: "unsupported-platform" };
  if (text.trim() === "") return { ok: false, reason: "empty" };
  deleteStaleFinanceCsv();
  let file: File;
  try {
    file = new File(Paths.cache, `dayform-transactions-${dateKey(now)}.csv`);
    file.create({ overwrite: true }); file.write(`﻿${text}`);
  } catch { return { ok: false, reason: "write-failed" }; }
  try { if (!(await Sharing.isAvailableAsync())) return { ok: false, reason: "sharing-unavailable" }; }
  catch { return { ok: false, reason: "sharing-unavailable" }; }
  try { await Sharing.shareAsync(file.uri, { mimeType: MIME, UTI: "public.comma-separated-values-text", dialogTitle: "Dayform transactions" }); return { ok: true }; }
  catch { return { ok: false, reason: "share-failed" }; }
}
