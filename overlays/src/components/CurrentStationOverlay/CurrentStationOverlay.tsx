import type { WorkoutMetrics } from '../../types/metrics';
import { OverlayWrapper } from '../shared/OverlayWrapper';
import { useTickingSeconds } from '../../hooks/useTickingSeconds';
import { formatDuration, formatStationValue, getStationCard, isRunStation } from './stationCards';
import './CurrentStationOverlay.css';

export interface CurrentStationOverlayProps {
  metrics: WorkoutMetrics | null;
  transparent?: boolean;
}

/**
 * Single-line Hyrox station card:
 *   {Name} | {Details} | Goal: {goal} | {live station time}
 *
 * Name and details only change on a station transition; the goal and the live
 * time hold fixed positions so the line does not jitter as the clock runs.
 */
export function CurrentStationOverlay({ metrics, transparent = false }: CurrentStationOverlayProps) {
  const stationName = metrics?.station_name;
  const hasData = stationName != null && stationName !== '';

  const card = getStationCard(stationName ?? '');
  const name = metrics?.station_custom_name?.trim() || card.title;
  const goal = metrics?.station_goal_time ?? card.defaultGoal ?? null;

  const liveSeconds = useTickingSeconds(hasData ? metrics?.station_time ?? 0 : null);

  // Run segments compare pace against pace: the live slot shows the pace over
  // this run only (from the wire), holding the ticking clock until it exists.
  const livePaceSeconds =
    stationName != null && isRunStation(stationName) && metrics?.station_pace_min_per_km != null
      ? metrics.station_pace_min_per_km * 60
      : null;
  const liveValue = livePaceSeconds ?? liveSeconds;
  const overGoal = hasData && goal != null && liveValue > goal;

  return (
    <OverlayWrapper hasData={hasData}>
      <div className={`widget station-overlay${transparent ? ' widget--transparent' : ''}`}>
        <span
          className={`station-overlay__name${!hasData ? ' station-overlay__name--empty' : ''}`}
          key={stationName ?? 'empty'}
        >
          {hasData ? name : 'No station'}
        </span>

        <span className="station-overlay__sep" aria-hidden="true" />

        <span className="station-overlay__details">{hasData ? card.details : '—'}</span>

        <span className="station-overlay__sep" aria-hidden="true" />

        <span className="station-overlay__goal">
          <span className="station-overlay__goal-label">Goal</span>
          <span className="station-overlay__goal-value">
            {hasData && goal != null ? formatStationValue(stationName, goal) : '–'}
          </span>
        </span>

        <span className="station-overlay__sep" aria-hidden="true" />

        <span className={`station-overlay__time${overGoal ? ' station-overlay__time--over' : ''}`}>
          {hasData
            ? livePaceSeconds != null
              ? formatStationValue(stationName, livePaceSeconds)
              : formatDuration(liveSeconds)
            : '0:00'}
        </span>
      </div>
    </OverlayWrapper>
  );
}
