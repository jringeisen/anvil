import { describe, expect, it } from "vitest";
import { belongsToAccount, shouldPersist } from "./persist";

describe("shouldPersist", () => {
  it("keeps lists", () => {
    expect(shouldPersist(["orgs", 1])).toBe(true);
    expect(shouldPersist(["servers", 1, "acme"])).toBe(true);
    expect(shouldPersist(["server", 1, "acme", "7"])).toBe(true);
    expect(shouldPersist(["server", 1, "acme", "7", "sites"])).toBe(true);
  });
  it("never keeps sensitive or volatile data", () => {
    expect(shouldPersist(["site", 1, "acme", "7", "70", "environment"])).toBe(false);
    expect(shouldPersist(["site", 1, "acme", "7", "70", "script"])).toBe(false);
    expect(shouldPersist(["server", 1, "acme", "7", "res", "databases"])).toBe(false);
    expect(shouldPersist(["resource-text", 1, "acme", "7", "scheduled-jobs", "3"])).toBe(false);
    expect(shouldPersist(["accounts"])).toBe(false);
  });
  it("matches an account's queries", () => {
    expect(belongsToAccount(["servers", 1, "acme"], 1)).toBe(true);
    expect(belongsToAccount(["servers", 2, "acme"], 1)).toBe(false);
  });
});
