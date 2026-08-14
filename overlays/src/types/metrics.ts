/** One completed Hyrox station, keyed by api name in `station_splits` */
export interface StationSplit {
  name: string;        // static api-facing name, e.g. "SkiErg"
  custom_name: string; // athlete's own label for the station
  goal: number;        // goal seconds (seconds per km for run stations)
  actual: number;      // seconds actually taken
}

/** Mirrors the WorkoutMetrics struct streamed by the iOS app (snake_case JSON) */
export interface WorkoutMetrics {
  workout_type: string;
  elapsed_seconds: number;
  heart_rate?: number;
  heart_rate_zone?: number; // 1–5
  active_energy_kcal?: number;
  distance_meters?: number;
  pace_min_per_km?: number;
  step_count?: number;
  latitude?: number;
  longitude?: number;
  elevation_meters?: number;
  timestamp: string; // ISO 8601

  // ─── Hyrox — present only while workout_type is "Hyrox" ───────────────
  total_time?: number;         // seconds since the race started
  station_time?: number;       // seconds spent in the current station
  station_goal_time?: number;  // goal seconds for the current station
  station_name?: string;       // api name, e.g. "sled_pull"
  station_custom_name?: string;
  station_index?: number;      // 0-based position in the race order
  station_pace_min_per_km?: number; // pace over the current run segment only; absent off-run
  station_splits?: Record<string, StationSplit>; // completed stations only
}

export const MOCK_METRICS: WorkoutMetrics = {
  workout_type: "Running",
  elapsed_seconds: 1845,
  heart_rate: 148,
  heart_rate_zone: 4,
  active_energy_kcal: 285,
  distance_meters: 4200,
  pace_min_per_km: 5.72,
  step_count: 4120,
  latitude: 37.7749,
  longitude: -122.4194,
  elevation_meters: 48,
  timestamp: "2026-02-24T12:30:45Z",
};

/** Mid-race: five stations banked, currently on the sled pull (index 5) */
export const MOCK_HYROX_METRICS: WorkoutMetrics = {
  workout_type: "Hyrox",
  elapsed_seconds: 1533,
  heart_rate: 168,
  heart_rate_zone: 4,
  active_energy_kcal: 412,
  distance_meters: 3400,
  pace_min_per_km: 5.68,
  step_count: 3980,
  timestamp: "2026-02-24T12:30:45Z",

  total_time: 1533.4,
  station_time: 78.5,
  station_goal_time: 240,
  station_name: "sled_pull",
  station_custom_name: "Sled Pull",
  station_index: 5,
  station_splits: {
    run_1:      { name: "Run 1",   custom_name: "Run 1",  goal: 330, actual: 322.4 },
    ski_erg:    { name: "SkiErg",  custom_name: "Ski",    goal: 270, actual: 261.4 },
    run_2:      { name: "Run 2",   custom_name: "Run 2",  goal: 330, actual: 335.8 },
    sled_push:  { name: "Sled Push", custom_name: "Push", goal: 180, actual: 194.2 },
    run_3:      { name: "Run 3",   custom_name: "Run 3",  goal: 330, actual: 341.1 },
  },
};
