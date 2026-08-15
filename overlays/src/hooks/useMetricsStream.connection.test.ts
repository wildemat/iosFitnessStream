import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { metricsStore, _resetForTests, _stream } from "./useMetricsStream";

const URL_A = "https://api.wildmat.dev/fitness/events?key=a";
const URL_B = "https://api.wildmat.dev/fitness/events?key=b";

// jsdom ships no EventSource, so the transport is stubbed to let each test
// drive open/error explicitly.
class FakeEventSource {
  static instances: FakeEventSource[] = [];
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;

  constructor(public url: string) {
    FakeEventSource.instances.push(this);
  }

  addEventListener() {}
  close() {
    this.closed = true;
  }

  static get latest() {
    return FakeEventSource.instances[FakeEventSource.instances.length - 1];
  }
}

const connection = () => metricsStore.getState().connection;

describe("SSE connection state", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeEventSource.instances = [];
    vi.stubGlobal("EventSource", FakeEventSource);
    _resetForTests();
  });

  afterEach(() => {
    _resetForTests();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("starts idle", () => {
    expect(connection()).toBe("idle");
  });

  it("reports connecting while the first attempt is in flight", () => {
    _stream.configure(URL_A, 0, true);

    expect(connection()).toBe("connecting");
    expect(FakeEventSource.latest.url).toBe(URL_A);
  });

  it("reports open once the stream opens", () => {
    _stream.configure(URL_A, 0, true);
    FakeEventSource.latest.onopen?.();

    expect(connection()).toBe("open");
  });

  it("reports unreachable when the stream errors before ever opening", () => {
    _stream.configure(URL_A, 0, true);
    FakeEventSource.latest.onerror?.();

    expect(connection()).toBe("unreachable");
  });

  it("reports reconnecting when an established stream drops", () => {
    _stream.configure(URL_A, 0, true);
    FakeEventSource.latest.onopen?.();
    FakeEventSource.latest.onerror?.();

    expect(connection()).toBe("reconnecting");
  });

  it("retries after 3 s and stays unreachable until it opens", () => {
    _stream.configure(URL_A, 0, true);
    FakeEventSource.latest.onerror?.();
    expect(FakeEventSource.instances).toHaveLength(1);

    vi.advanceTimersByTime(3000);

    expect(FakeEventSource.instances).toHaveLength(2);
    expect(connection()).toBe("unreachable");

    FakeEventSource.latest.onopen?.();
    expect(connection()).toBe("open");
  });

  it("returns to idle and closes the socket when listening stops", () => {
    _stream.configure(URL_A, 0, true);
    FakeEventSource.latest.onopen?.();
    const socket = FakeEventSource.latest;

    _stream.configure(URL_A, 0, false);

    expect(connection()).toBe("idle");
    expect(socket.closed).toBe(true);
  });

  it("treats a URL change as a fresh connection, not a reconnect", () => {
    _stream.configure(URL_A, 0, true);
    FakeEventSource.latest.onopen?.();

    _stream.configure(URL_B, 0, true);
    expect(connection()).toBe("connecting");

    FakeEventSource.latest.onerror?.();
    expect(connection()).toBe("unreachable");
  });

  it("stops retrying once listening is turned off", () => {
    _stream.configure(URL_A, 0, true);
    FakeEventSource.latest.onerror?.();

    _stream.configure(URL_A, 0, false);
    vi.advanceTimersByTime(10_000);

    expect(FakeEventSource.instances).toHaveLength(1);
  });
});
