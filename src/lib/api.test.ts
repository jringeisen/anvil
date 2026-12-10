import { describe, expect, it } from "vitest";
import { commandInProgress, deploymentInProgress, phpId, phpLabel } from "./api";
import { duration } from "../components/ui";

describe("formatting helpers", () => {
  it("formats Forge PHP identifiers", () => {
    expect(phpLabel("php84")).toBe("8.4");
    expect(phpLabel("php710")).toBe("7.10");
    expect(phpLabel(undefined)).toBe("—");
  });

  it("converts PHP versions to Forge ids", () => {
    expect(phpId("8.4")).toBe("php84");
    expect(phpLabel(phpId("8.5"))).toBe("8.5");
  });

  it("formats durations", () => {
    expect(duration("2026-01-01T00:00:00Z", "2026-01-01T00:00:42Z")).toBe("42s");
    expect(duration("2026-01-01T00:00:00Z", "2026-01-01T00:02:05Z")).toBe("2m 5s");
    expect(duration("2026-01-01T00:00:00Z", null)).toBeNull();
  });
});

describe("polling guards", () => {
  it("only treats active deployments as in progress", () => {
    for (const s of ["queued", "pending", "deploying"]) expect(deploymentInProgress(s)).toBe(true);
    for (const s of ["finished", "failed", "failed-build", "cancelled", undefined]) expect(deploymentInProgress(s)).toBe(false);
  });

  it("only treats waiting or running commands as in progress", () => {
    expect(commandInProgress("running")).toBe(true);
    expect(commandInProgress("waiting")).toBe(true);
    expect(commandInProgress("timeout")).toBe(false);
  });
});
