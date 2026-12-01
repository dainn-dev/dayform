import { Platform } from "react-native";
import { File, Paths } from "expo-file-system";
import * as DocumentPicker from "expo-document-picker";
import * as Sharing from "expo-sharing";
import type { CategoriesState } from "./categories";
import type { FinanceStateV2 } from "./finance-model";
import type { SpecialDaysState } from "./special-days";
import type { CycleState } from "./cycle";
import type { Task } from "./planner";
import { MAX_BACKUP_BYTES, backupFileName, serializeBackup } from "./backup";
import { checkBackupSize, checkBackupText } from "./backup-size";
import { utf8Length } from "./text-size";

/**
 * Expo adapter for backup export/import (not unit tested; the pure logic is in ./backup).
 * Uses the current object-based `expo-file-system` API (File / Paths), not `expo-file-system/legacy`.
 */

const JSON_MIME_TYPE = "application/json";
const SHARE_DIALOG_TITLE = "Dayform backup";
const BACKUP_FILE_PATTERN = /^dayform-backup-.*\.json$/;

export type ExportResult =
  | { ok: true }
  | { ok: false; reason: "sharing-unavailable" | "share-failed" | "write-failed" | "unsupported-platform" };
export type PickResult =
  | { ok: true; text: string }
  | { ok: false; reason: "cancelled" | "read-failed" | "too-large" | "unsupported-platform" };

/**
 * Best-effort removal of one file. A failure is deliberately ignored: this only removes plaintext
 * leftovers from the cache, which the OS also evicts, and must never block the user's action.
 */
function removeQuietly(file: File): void {
  try {
    if (file.exists) file.delete();
  } catch {
    // Best-effort cleanup, see above.
  }
}

/**
 * Deletes backups left in the cache by earlier exports: before writing a new one, when the tracker is deleted and
 * once when the app starts. A shared file is deliberately kept until then (the receiving app may read it lazily),
 * so a backup with tracker data can stay in the app-private cache until the next start or export. Never throws.
 */
export function deleteStaleBackups(): void {
  try {
    for (const entry of Paths.cache.list()) {
      if (entry instanceof File && BACKUP_FILE_PATTERN.test(entry.name)) removeQuietly(entry);
    }
  } catch {
    // Best-effort cleanup: an unreadable cache directory must not stop the export.
  }
}

function writeBackupFile(
  tasks: readonly Task[], categories: CategoriesState | undefined, cycle: CycleState | undefined, specialDays: SpecialDaysState | undefined,
  finance: FinanceStateV2 | undefined,
): File | null {
  try {
    deleteStaleBackups();
    const file = new File(Paths.cache, backupFileName(new Date()));
    const text = serializeBackup(tasks, new Date(), { categories, specialDays, cycle, finance });
    // Never create a backup that the picker/parser will refuse on import.
    if (utf8Length(text) > MAX_BACKUP_BYTES) return null;
    file.create({ overwrite: true });
    file.write(text);
    return file;
  } catch {
    return null;
  }
}

async function canShare(): Promise<boolean> {
  try {
    return await Sharing.isAvailableAsync();
  } catch {
    return false;
  }
}

/**
 * Writes the backup JSON to the cache directory, then opens the system share sheet. The file is kept after sharing
 * (the receiving app may read it lazily) and removed by the next export and at app start (`deleteStaleBackups`),
 * including when it holds tracker data (health data). `categories` is written
 * into the file only when it holds customisations, `cycle` (health data) only when the tracker is on or has periods.
 * `shareAsync` resolves whether or not the user picked a target and rejects only on a real failure,
 * so a dismissed sheet is a success here.
 */
export async function exportBackupFile(
  tasks: readonly Task[],
  categories?: CategoriesState,
  cycle?: CycleState,
  specialDays?: SpecialDaysState,
  finance?: FinanceStateV2,
): Promise<ExportResult> {
  if (Platform.OS === "web") return { ok: false, reason: "unsupported-platform" };
  const file = writeBackupFile(tasks, categories, cycle, specialDays, finance);
  if (file === null) return { ok: false, reason: "write-failed" };
  if (!(await canShare())) return { ok: false, reason: "sharing-unavailable" };
  // The file is deliberately NOT deleted when the share call settles: the chosen app (mail, a drive) may read it
  // lazily after the sheet closes, and a deleted file would silently send an empty backup. The cached copy is removed
  // the next time the app starts (deleteStaleBackups) and before the next export.
  try {
    await Sharing.shareAsync(file.uri, {
      mimeType: JSON_MIME_TYPE,
      UTI: "public.json",
      dialogTitle: SHARE_DIALOG_TITLE,
    });
    return { ok: true };
  } catch {
    return { ok: false, reason: "share-failed" };
  }
}

/** Reads a picked copy as text, refusing anything over MAX_BACKUP_BYTES before it is loaded. */
async function readAsset(asset: DocumentPicker.DocumentPickerAsset): Promise<PickResult> {
  const file = new File(asset.uri);
  try {
    const sizeCheck = checkBackupSize(asset.size, file.size, MAX_BACKUP_BYTES);
    if (sizeCheck === "unknown") return { ok: false, reason: "read-failed" };
    if (sizeCheck === "too-large") return { ok: false, reason: "too-large" };
    const text = await file.text();
    return checkBackupText(text, MAX_BACKUP_BYTES) === "too-large" ? { ok: false, reason: "too-large" } : { ok: true, text };
  } catch {
    return { ok: false, reason: "read-failed" };
  } finally {
    removeQuietly(file);
  }
}

/** Opens the document picker and returns the chosen file's UTF-8 text (a backup by default; `types` picks another kind of file, e.g. a calendar). */
export async function pickBackupText(types: string[] = [JSON_MIME_TYPE, "*/*"]): Promise<PickResult> {
  if (Platform.OS === "web") return { ok: false, reason: "unsupported-platform" };
  let picked: DocumentPicker.DocumentPickerResult;
  try {
    picked = await DocumentPicker.getDocumentAsync({
      type: types,
      copyToCacheDirectory: true,
      multiple: false,
    });
  } catch {
    return { ok: false, reason: "read-failed" };
  }
  if (picked.canceled) return { ok: false, reason: "cancelled" };
  const asset = picked.assets[0];
  if (!asset) return { ok: false, reason: "cancelled" };
  return readAsset(asset);
}
