import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/tray", () => ({}));
vi.mock("@tauri-apps/api/menu", () => ({}));
vi.mock("@tauri-apps/api/core", () => ({}));
vi.mock("@tauri-apps/plugin-notification", () => ({}));

const { signature, trayTitle } = await import("./tray");
import type { Account } from "./api";

const acct = (id: number, label: string) => ({ id, label }) as Account;

describe("tray", () => {
  it("shows a count only while deploying", () => {
    expect(trayTitle(0)).toBe("");
    expect(trayTitle(2)).toBe("2");
  });
  it("signature changes only with what the menu shows", () => {
    const a = signature([acct(1, "Acme")], []);
    expect(signature([acct(1, "Acme")], [])).toBe(a);
    expect(signature([acct(1, "Acme Co")], [])).not.toBe(a);
    expect(
      signature([acct(1, "Acme")], [{ key: "k", site: "s", account: { label: "Acme", color: "#f00" }, href: "/" }]),
    ).not.toBe(a);
  });
});
