import { describe, it, expect } from "vitest";
import { describeConnection } from "./connectionStatus";

describe("describeConnection", () => {
  it("distinguishes a stream that never opened from one waiting on data", () => {
    const unreachable = describeConnection("unreachable", false, false);
    const waiting = describeConnection("open", false, false);

    expect(unreachable.tone).toBe("error");
    expect(waiting.tone).toBe("warn");
    expect(unreachable.label).not.toBe(waiting.label);
  });

  it("reports stopped when not listening", () => {
    expect(describeConnection("idle", false, false).tone).toBe("idle");
  });

  it("reports ok only when connected with fresh metrics", () => {
    expect(describeConnection("open", false, true).tone).toBe("ok");
  });

  it("warns when connected but the feed has gone stale", () => {
    const status = describeConnection("open", true, true);
    expect(status.tone).toBe("warn");
    expect(status.label).toBe("Signal lost");
  });

  it("distinguishes a dropped stream from one that never connected", () => {
    expect(describeConnection("reconnecting", false, false).label).not.toBe(
      describeConnection("unreachable", false, false).label,
    );
  });

  it("always supplies a tooltip explaining the state", () => {
    const states = [
      "idle",
      "connecting",
      "open",
      "reconnecting",
      "unreachable",
    ] as const;
    for (const state of states) {
      expect(describeConnection(state, false, false).detail.length).toBeGreaterThan(0);
    }
  });
});
