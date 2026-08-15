import { describe, it, expect } from "vitest";
import {
  readKeyFromLocation,
  readServerFromLocation,
  withApiKey,
} from "./streamUrl";

function loc(search: string, hash: string): Location {
  return { search, hash } as Location;
}

describe("readKeyFromLocation", () => {
  it("reads the key from the hash fragment", () => {
    expect(readKeyFromLocation(loc("", "#key=abc123"))).toBe("abc123");
  });

  it("falls back to the query string", () => {
    expect(readKeyFromLocation(loc("?key=abc123", ""))).toBe("abc123");
  });

  it("prefers the hash when both are present", () => {
    expect(readKeyFromLocation(loc("?key=query", "#key=hash"))).toBe("hash");
  });

  it("ignores other params", () => {
    expect(readKeyFromLocation(loc("?preset=hyrox", "#panel=1"))).toBeNull();
  });

  it("treats an empty key as absent so localStorage can take over", () => {
    expect(readKeyFromLocation(loc("?key=", "#key="))).toBeNull();
  });
});

describe("readServerFromLocation", () => {
  it("reads the endpoint override from either query or hash", () => {
    expect(readServerFromLocation(loc("?server=http://10.0.0.4:8080/events", ""))).toBe(
      "http://10.0.0.4:8080/events",
    );
    expect(readServerFromLocation(loc("", "#server=http://10.0.0.4:8080/events"))).toBe(
      "http://10.0.0.4:8080/events",
    );
  });

  it("returns null when absent so the default endpoint applies", () => {
    expect(readServerFromLocation(loc("?preset=hyrox", ""))).toBeNull();
  });
});

describe("withApiKey", () => {
  const BASE = "https://api.wildmat.dev/fitness/events";

  it("returns the URL unchanged when there is no key", () => {
    expect(withApiKey(BASE, "")).toBe(BASE);
  });

  it("appends the key", () => {
    expect(withApiKey(BASE, "abc123")).toBe(`${BASE}?key=abc123`);
  });

  it("preserves an existing query string", () => {
    expect(withApiKey(`${BASE}?room=main`, "abc123")).toBe(
      `${BASE}?room=main&key=abc123`,
    );
  });

  it("replaces a key already present rather than duplicating it", () => {
    expect(withApiKey(`${BASE}?key=old`, "new")).toBe(`${BASE}?key=new`);
  });

  it("percent-encodes keys containing URL-significant characters", () => {
    expect(withApiKey(BASE, "a+b/c=d")).toBe(`${BASE}?key=a%2Bb%2Fc%3Dd`);
  });

  it("resolves a relative endpoint against the page", () => {
    expect(withApiKey("/events", "abc")).toBe(
      `${window.location.origin}/events?key=abc`,
    );
  });
});
