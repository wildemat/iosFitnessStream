import type { WorkoutMetrics } from '../../types/metrics';
import { OverlayWrapper } from '../shared/OverlayWrapper';
import { useTickingSeconds } from '../../hooks/useTickingSeconds';
import {
  formatDuration,
  formatStationValue,
} from '../CurrentStationOverlay/stationCards';
import { deriveScorecardRows, totalGoalSeconds } from './scorecardRows';
import './HyroxScorecardOverlay.css';

export interface HyroxScorecardOverlayProps {
  metrics: WorkoutMetrics | null;
  transparent?: boolean;
}

/** Compares an actual against its goal, ignoring sub-second noise. */
function pace(goal: number | null, actual: number | null): 'under' | 'over' | 'even' {
  if (goal == null || actual == null) return 'even';
  if (actual < goal - 0.5) return 'under';
  if (actual > goal + 0.5) return 'over';
  return 'even';
}

/**
 * Full-race scorecard: one row per Hyrox segment, goal against actual.
 * Completed rows are banked from the splits, the current row runs live, and
 * everything ahead shows its goal only.
 */
export function HyroxScorecardOverlay({ metrics, transparent = false }: HyroxScorecardOverlayProps) {
  const hasData = metrics?.workout_type === 'Hyrox' || metrics?.station_name != null;

  const liveStationSeconds = useTickingSeconds(hasData ? metrics?.station_time ?? 0 : null);
  const rows = deriveScorecardRows(metrics, hasData ? liveStationSeconds : null);

  const goalTotal = totalGoalSeconds(rows);
  const totalSeconds = useTickingSeconds(hasData ? metrics?.total_time ?? 0 : null);
  const raceComplete = rows.every((r) => r.state === 'done');

  return (
    <OverlayWrapper hasData={hasData}>
      <div className={`widget scorecard${transparent ? ' widget--transparent' : ''}`}>
        <div className="scorecard__head">
          <span className="scorecard__col-station">Station</span>
          <span className="scorecard__col-value">Goal</span>
          <span className="scorecard__col-value">Actual</span>
        </div>

        <div className="scorecard__rows">
          {rows.map((row, i) => (
            <div key={`${row.station}-${i}`} className={`scorecard__row scorecard__row--${row.state}`}>
              <span className="scorecard__col-station scorecard__label">{row.label}</span>
              <span className="scorecard__col-value scorecard__goal">
                {row.goalSeconds != null ? formatStationValue(row.station, row.goalSeconds) : '–'}
              </span>
              <span
                className={`scorecard__col-value scorecard__actual scorecard__actual--${pace(
                  row.goalSeconds,
                  row.actualSeconds,
                )}`}
              >
                {row.state === 'upcoming' || row.actualSeconds == null
                  ? '–'
                  : formatStationValue(row.station, row.actualSeconds)}
              </span>
            </div>
          ))}
        </div>

        <div className={`scorecard__row scorecard__total${raceComplete ? ' scorecard__total--final' : ''}`}>
          <span className="scorecard__col-station scorecard__label">
            {raceComplete ? 'Finish' : 'Total'}
          </span>
          <span className="scorecard__col-value scorecard__goal">
            {goalTotal != null ? formatDuration(goalTotal) : '–'}
          </span>
          <span
            className={`scorecard__col-value scorecard__actual scorecard__actual--${pace(
              goalTotal,
              hasData ? totalSeconds : null,
            )}`}
          >
            {hasData ? formatDuration(totalSeconds) : '–'}
          </span>
        </div>
      </div>
    </OverlayWrapper>
  );
}
