/**
 * Static display artifacts for the 16 Hyrox segments.
 *
 * The wire payload only carries api names, live times and goals — everything
 * an overlay prints about *what* a station is comes from this file.  Edit the
 * titles, details and default goals here to match the race being streamed.
 */

/** Race order — every scorecard row and station index derives from this list. */
export const HYROX_STATION_ORDER = [
  'run_1',
  'ski_erg',
  'run_2',
  'sled_push',
  'run_3',
  'sled_pull',
  'run_4',
  'burpee_broad_jumps',
  'run_5',
  'rowing',
  'run_6',
  'farmers_carry',
  'run_7',
  'sandbag_lunges',
  'run_8',
  'wall_balls',
] as const;

export type HyroxStationName = (typeof HYROX_STATION_ORDER)[number];

export interface StationCard {
  /** Display name — may repeat across stations (all runs read "1km Run"). */
  title: string;
  /** Sub-label describing the work: distance, weight, reps. */
  details: string;
  /**
   * Fallback goal in seconds, used for stations the athlete has not reached
   * yet (the wire only sends a goal for the current and completed stations).
   * Runs are goal *pace* — seconds per km — which for a 1 km run is the same
   * number as the goal time.
   */
  defaultGoal?: number;
}

const RUN: StationCard = { title: '1km Run', details: '1000 m', defaultGoal: 330 };

export const STATION_CARDS: Record<HyroxStationName, StationCard> = {
  run_1: RUN,
  ski_erg:            { title: 'SkiErg',             details: '1000 m',                 defaultGoal: 270 },
  run_2: RUN,
  sled_push:          { title: 'Sled Push',          details: '350lb - 50 meters',      defaultGoal: 180 },
  run_3: RUN,
  sled_pull:          { title: 'Sled Pull',          details: '250lb - 50 meters',      defaultGoal: 240 },
  run_4: RUN,
  burpee_broad_jumps: { title: 'Burpee Broad Jumps', details: '80 meters',              defaultGoal: 300 },
  run_5: RUN,
  rowing:             { title: 'Rowing',             details: '1000 m',                 defaultGoal: 240 },
  run_6: RUN,
  farmers_carry:      { title: 'Farmers Carry',      details: '2x53lb - 200 meters',    defaultGoal: 120 },
  run_7: RUN,
  sandbag_lunges:     { title: 'Sandbag Lunges',     details: '45lb - 100 meters',      defaultGoal: 240 },
  run_8: RUN,
  wall_balls:         { title: 'Wall Balls',         details: '20lb - 100 reps',        defaultGoal: 330 },
};

/** Run stations are reported as pace (seconds per km) rather than plain time. */
export function isRunStation(apiName: string): boolean {
  return apiName.startsWith('run_');
}

/** Turns an unrecognised api name into something printable: `wall_balls` → `Wall Balls`. */
function humanize(apiName: string): string {
  return apiName
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

/** Never throws on an unknown station — the wire can add segments before we do. */
export function getStationCard(apiName: string): StationCard {
  return (
    STATION_CARDS[apiName as HyroxStationName] ?? {
      title: humanize(apiName),
      details: '',
    }
  );
}

/** `4:10`, or `1:04:10` once past an hour. */
export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  }
  return `${m}:${String(sec).padStart(2, '0')}`;
}

/** `5:30 /km` */
export function formatPace(secondsPerKm: number): string {
  return `${formatDuration(secondsPerKm)} /km`;
}

/** Formats a station value as pace for runs and as plain time for everything else. */
export function formatStationValue(apiName: string, seconds: number | null | undefined): string {
  if (seconds == null) return '–';
  return isRunStation(apiName) ? formatPace(seconds) : formatDuration(seconds);
}
