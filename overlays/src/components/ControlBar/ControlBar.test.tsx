import { describe, it, expect, afterEach, beforeAll } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { ControlBar } from "./ControlBar";
import { metricsStore, _resetForTests } from "../../hooks/useMetricsStream";
import { MOCK_HYROX_METRICS } from "../../types/metrics";

// Rendered on the client rather than via renderToStaticMarkup: zustand serves
// the store's *initial* state as its server snapshot, so a static render can
// never observe a connection state set by the test.
let mounted: ReturnType<typeof createRoot> | null = null;

function render(): string {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  mounted = root;
  act(() => {
    root.render(
      <ControlBar
        serverUrl="https://api.wildmat.dev/fitness/events"
        delayMs={0}
        apiKey=""
        listening
        onSave={() => {}}
        onListeningChange={() => {}}
      />,
    );
  });
  return container.innerHTML;
}

describe("ControlBar connection status", () => {
  beforeAll(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterEach(() => {
    act(() => mounted?.unmount());
    mounted = null;
    _resetForTests();
    document.body.innerHTML = "";
  });

  it("reports a stream that never opened as a connection failure", () => {
    metricsStore.setState({ connection: "unreachable" });

    const html = render();
    expect(html).toContain("No connection");
    expect(html).toContain("control-bar__status--error");
  });

  it("reports an open stream with no metrics as waiting, not failed", () => {
    metricsStore.setState({ connection: "open", metrics: null });

    const html = render();
    expect(html).toContain("Waiting for data");
    expect(html).not.toContain("control-bar__status--error");
  });

  it("reports a live feed", () => {
    metricsStore.setState({
      connection: "open",
      metrics: MOCK_HYROX_METRICS,
      isStale: false,
    });

    const html = render();
    expect(html).toContain("Receiving");
    expect(html).toContain("control-bar__status--ok");
  });

  it("reports a stale feed while holding the last known values", () => {
    metricsStore.setState({
      connection: "open",
      metrics: MOCK_HYROX_METRICS,
      isStale: true,
    });

    const html = render();
    expect(html).toContain("Signal lost");
    expect(html).toContain("control-bar__status--warn");
  });
});
