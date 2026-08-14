import type { WorkoutMetrics } from '../../types/metrics';
import {
  HYROX_STATION_ORDER,
  getStationCard,
  isRunStation,
  type HyroxStationName,
} from '../CurrentStationOverlay/stationCards';

export type RowState = 'done' | 'current' | 'upcoming';

export interface ScorecardRow {
  station: HyroxStationName;
  label: string;
  goalSeconds: number | null;
  actualSeconds: number | null;
  state: RowState;
  isRun: boolean;
}

/**
 * Resolves which segment the athlete is on.
 *
 * `station_name` wins over `station_index` because the name is what the splits
 * are keyed by; the index is only a fallback for names we do not recognise.
 */
export function currentStationIndex(metrics: WorkoutMetrics | null): number {
  if (!metrics) return -1;
  if (metrics.station_name) {
    const byName = HYROX_STATION_ORDER.indexOf(metrics.station_name as HyroxStationName);
    if (byName !== -1) return byName;
  }
  return metrics.station_index ?? -1;
}

/**
 * Builds one row per station in race order.
 *
 * Completed stations come from `station_splits`, the current station shows the
 * live clock as its actual, and stations still ahead show their goal with no
 * actual.  Labels prefer the athlete's own naming, falling back to the static
 * card title.
 */
export function deriveScorecardRows(
  metrics: WorkoutMetrics | null,
  liveStationSeconds: number | null = null,
): ScorecardRow[] {
  const currentIndex = currentStationIndex(metrics);
  const splits = metrics?.station_splits ?? {};

  return HYROX_STATION_ORDER.map((station, i) => {
    const card = getStationCard(station);
    const split = splits[station];
    const isCurrent = split == null && i === currentIndex;
    const isDone = split != null || (currentIndex !== -1 && i < currentIndex);

    const state: RowState = isDone ? 'done' : isCurrent ? 'current' : 'upcoming';

    const customLabel = isCurrent ? metrics?.station_custom_name : split?.custom_name;
    const label = customLabel?.trim() || card.title;

    const goalSeconds =
      split?.goal ??
      (isCurrent ? metrics?.station_goal_time : undefined) ??
      card.defaultGoal ??
      null;

    let actualSeconds: number | null = split?.actual ?? null;
    if (actualSeconds == null && isCurrent) {
      // A live run row compares pace against pace; the ticking clock is only
      // a stand-in until the wire has enough distance to report one.
      const livePace =
        isRunStation(station) && metrics?.station_pace_min_per_km != null
          ? metrics.station_pace_min_per_km * 60
          : null;
      actualSeconds = livePace ?? liveStationSeconds ?? metrics?.station_time ?? null;
    }

    return { station, label, goalSeconds, actualSeconds, state, isRun: isRunStation(station) };
  });
}

/** Sum of every row's goal, for the scorecard total. Null once any goal is unknown. */
export function totalGoalSeconds(rows: ScorecardRow[]): number | null {
  let sum = 0;
  for (const row of rows) {
    if (row.goalSeconds == null) return null;
    sum += row.goalSeconds;
  }
  return sum;
}
