import { describe, expect, test } from "bun:test";
import { MAX_BACKUP_BYTES } from "./backup";
import { checkBackupSize, checkBackupText } from "./backup-size";

describe("checkBackupSize", () => {
  test("uses the larger of the picker and file sizes", () => {
    expect(checkBackupSize(10, MAX_BACKUP_BYTES + 1, MAX_BACKUP_BYTES)).toBe("too-large");
    expect(checkBackupSize(MAX_BACKUP_BYTES + 1, 10, MAX_BACKUP_BYTES)).toBe("too-large");
    expect(checkBackupSize(MAX_BACKUP_BYTES, MAX_BACKUP_BYTES, MAX_BACKUP_BYTES)).toBe("ok");
  });

  test("refuses to read a file whose size is unknown from both sources", () => {
    expect(checkBackupSize(null, null, MAX_BACKUP_BYTES)).toBe("unknown");
    expect(checkBackupSize(undefined, undefined, MAX_BACKUP_BYTES)).toBe("unknown");
    expect(checkBackupSize(5, null, MAX_BACKUP_BYTES)).toBe("ok");
  });
});

describe("checkBackupText", () => {
  test("measures UTF-8 bytes, not characters", () => {
    const text = "ế".repeat(Math.floor(MAX_BACKUP_BYTES / 3) + 1);
    expect(text.length).toBeLessThan(MAX_BACKUP_BYTES);
    expect(checkBackupText(text, MAX_BACKUP_BYTES)).toBe("too-large");
    expect(checkBackupText("ế".repeat(Math.floor(MAX_BACKUP_BYTES / 3)), MAX_BACKUP_BYTES)).toBe("ok");
  });
});
