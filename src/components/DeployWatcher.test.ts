import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/plugin-notification", () => ({}));

const { outcome, pickDeployment } = await import("./DeployWatcher");
import type { Deployment } from "../lib/api";

const dep = (id: string, status: string): Deployment => ({ id, type: "deployments", attributes: { status } }) as Deployment;

describe("outcome", () => {
  it("waits while running and reports the end state", () => {
    expect(outcome("deploying")).toBeNull();
    expect(outcome("queued")).toBeNull();
    expect(outcome("finished")).toBe("ok");
    expect(outcome("failed")).toBe("failed");
    expect(outcome("failed-build")).toBe("failed");
    expect(outcome("cancelled")).toBe("failed");
  });
});

describe("pickDeployment", () => {
  const list = [dep("3", "deploying"), dep("2", "finished"), dep("1", "finished")];
  it("follows the id Forge returned", () => {
    expect(pickDeployment(list, "2", new Set())?.id).toBe("2");
  });
  it("otherwise follows the first deployment that is new since the deploy", () => {
    expect(pickDeployment(list, undefined, new Set(["1", "2"]))?.id).toBe("3");
    expect(pickDeployment(list, undefined, new Set(["1", "2", "3"]))).toBeUndefined();
  });
});
