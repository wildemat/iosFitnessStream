import type { ConnectionState } from "../hooks/useMetricsStream";

export type StatusTone = "idle" | "ok" | "warn" | "error";

export interface ConnectionStatus {
  label: string;
  tone: StatusTone;
  /** Tooltip spelling out the likely cause and next step. */
  detail: string;
}

/**
 * Maps transport state plus data freshness to a single status readout.
 *
 * The distinction that matters: a connection that never opened (bad key, wrong
 * URL, host down) reads differently from one that opened and is waiting on a
 * workout, which previously looked identical — both simply showed no metrics.
 */
export function describeConnection(
  connection: ConnectionState,
  isStale: boolean,
  hasMetrics: boolean,
): ConnectionStatus {
  switch (connection) {
    case "idle":
      return {
        label: "Stopped",
        tone: "idle",
        detail: "Not connected. Press Live to start listening.",
      };
    case "connecting":
      return {
        label: "Connecting…",
        tone: "warn",
        detail: "Opening the event stream.",
      };
    case "unreachable":
      return {
        label: "No connection",
        tone: "error",
        detail:
          "The stream never opened — the server rejected the request or is unreachable. Check the endpoint URL and API key.",
      };
    case "reconnecting":
      return {
        label: "Reconnecting…",
        tone: "warn",
        detail: "The stream dropped. Retrying every 3 s.",
      };
    case "open":
      if (isStale) {
        return {
          label: "Signal lost",
          tone: "warn",
          detail:
            "Connected, but no metrics for over 20 s. Showing the last known values — check that the workout is still running on the phone.",
        };
      }
      if (!hasMetrics) {
        return {
          label: "Waiting for data",
          tone: "warn",
          detail:
            "Connected. No metrics yet — start a workout on the phone to begin streaming.",
        };
      }
      return {
        label: "Receiving",
        tone: "ok",
        detail: "Connected and receiving live metrics.",
      };
  }
}
