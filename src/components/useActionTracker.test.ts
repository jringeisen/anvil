import { describe, expect, it } from "vitest";
import { pickEvent } from "./useActionTracker";
import type { ServerEvent } from "../lib/api";

const ev = (id: string, description: string, created = "2026-12-10T10:00:00Z"): ServerEvent => ({
  id,
  type: "events",
  attributes: { description, created_at: created, updated_at: created },
});

describe("pickEvent", () => {
  it("recognises the event Forge logs for a restart (shape seen live)", () => {
    const before = new Set(["250796461", "250794351"]);
    const events = [ev("250797154", "Restarting Nginx"), ev("250796461", "Restarting Nginx"), ev("250794351", "Restarting Nginx")];
    expect(pickEvent(events, before, ["nginx"])?.id).toBe("250797154");
  });

  const baseline = new Set(["1", "2"]);

  it("ignores events that existed before the action", () => {
    expect(pickEvent([ev("2", "Restarting Nginx"), ev("1", "Restarting Nginx")], baseline, ["nginx"])).toBeUndefined();
  });

  it("prefers a new event that mentions the service", () => {
    const events = [ev("4", "Updating firewall"), ev("3", "Restarting NGINX"), ev("2", "old")];
    expect(pickEvent(events, baseline, ["nginx"])?.id).toBe("3");
  });

  it("falls back to the newest new event when none mention the service", () => {
    expect(pickEvent([ev("5", "Something"), ev("2", "old")], baseline, ["redis"])?.id).toBe("5");
  });
});
