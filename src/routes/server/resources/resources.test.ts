import { describe, expect, it } from "vitest";
import { randomPassword } from "./Databases";
import { formatBytes } from "./Backups";

describe("randomPassword", () => {
  it("is long, unambiguous and different each time", () => {
    const a = randomPassword();
    expect(a).toHaveLength(24);
    expect(a).toMatch(/^[A-HJ-NP-Za-km-z2-9]+$/);
    expect(randomPassword()).not.toBe(a);
  });
});

describe("formatBytes", () => {
  it("formats sizes", () => {
    expect(formatBytes(0)).toBe("—");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(5 * 1024 ** 3)).toBe("5.0 GB");
  });
});

import { backupBusy } from "./Backups";
describe("backupBusy", () => {
  it("treats -ing, pending and queued states as in progress", () => {
    expect(backupBusy("running")).toBe(true);
    expect(backupBusy("pending")).toBe(true);
    expect(backupBusy("success")).toBe(false);
    expect(backupBusy("failed")).toBe(false);
    expect(backupBusy(undefined)).toBe(false);
  });
});
