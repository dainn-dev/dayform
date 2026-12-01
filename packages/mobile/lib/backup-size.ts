import { utf8Length } from "./text-size";

export type BackupSizeResult = "ok" | "too-large" | "unknown";

/** The larger of the picker's and the file's reported size; a file with neither is never read whole. */
export function checkBackupSize(pickerSize: number | null | undefined, fileSize: number | null | undefined, maxBytes: number): BackupSizeResult {
  if (pickerSize == null && fileSize == null) return "unknown";
  return Math.max(pickerSize ?? 0, fileSize ?? 0) > maxBytes ? "too-large" : "ok";
}

/** The size of text that was actually read, in UTF-8 bytes (not JavaScript characters). */
export function checkBackupText(text: string, maxBytes: number): Exclude<BackupSizeResult, "unknown"> {
  return utf8Length(text) > maxBytes ? "too-large" : "ok";
}
