import { describe, it, expect } from 'vitest';
import { deriveScorecardRows, currentStationIndex, totalGoalSeconds } from './scorecardRows';
import { MOCK_HYROX_METRICS } from '../../types/metrics';
import type { WorkoutMetrics } from '../../types/metrics';
import { HYROX_STATION_ORDER, STATION_CARDS } from '../CurrentStationOverlay/stationCards';

describe('Hyrox scorecard row derivation', () => {
  it('returns one row per station in race order', () => {
    const rows = deriveScorecardRows(MOCK_HYROX_METRICS);
    expect(rows.map((r) => r.station)).toEqual([...HYROX_STATION_ORDER]);
  });

  it('splits the race into done / current / upcoming around the current station', () => {
    const rows = deriveScorecardRows(MOCK_HYROX_METRICS);
    // Mock is on sled_pull (index 5) with the first five stations banked
    expect(rows.slice(0, 5).map((r) => r.state)).toEqual(Array(5).fill('done'));
    expect(rows[5].state).toBe('current');
    expect(rows.slice(6).every((r) => r.state === 'upcoming')).toBe(true);
  });

  it('fills completed rows from station_splits', () => {
    const rows = deriveScorecardRows(MOCK_HYROX_METRICS);
    const skiErg = rows[1];
    expect(skiErg.label).toBe('Ski'); // custom_name from the split
    expect(skiErg.goalSeconds).toBe(270);
    expect(skiErg.actualSeconds).toBe(261.4);
  });

  it('shows the live clock as the actual for the current station', () => {
    const rows = deriveScorecardRows(MOCK_HYROX_METRICS, 91.2);
    expect(rows[5].actualSeconds).toBe(91.2);
    expect(rows[5].goalSeconds).toBe(240);
    expect(rows[5].label).toBe('Sled Pull'); // station_custom_name
  });

  it('falls back to station_time when no live clock is supplied', () => {
    const rows = deriveScorecardRows(MOCK_HYROX_METRICS);
    expect(rows[5].actualSeconds).toBe(MOCK_HYROX_METRICS.station_time);
  });

  it('gives upcoming rows a goal from the station card and no actual', () => {
    const rows = deriveScorecardRows(MOCK_HYROX_METRICS);
    const wallBalls = rows[15];
    expect(wallBalls.state).toBe('upcoming');
    expect(wallBalls.label).toBe('Wall Balls');
    expect(wallBalls.goalSeconds).toBe(STATION_CARDS.wall_balls.defaultGoal);
    expect(wallBalls.actualSeconds).toBeNull();
  });

  it('flags run stations so callers can format them as pace', () => {
    const rows = deriveScorecardRows(MOCK_HYROX_METRICS);
    expect(rows[0].isRun).toBe(true);
    expect(rows[1].isRun).toBe(false);
  });

  it('marks every row done once all splits are in', () => {
    const splits = { ...MOCK_HYROX_METRICS.station_splits };
    HYROX_STATION_ORDER.forEach((station) => {
      const goal = STATION_CARDS[station].defaultGoal ?? 300;
      splits[station] = { name: station, custom_name: '', goal, actual: goal + 3 };
    });
    const rows = deriveScorecardRows({ ...MOCK_HYROX_METRICS, station_splits: splits });
    expect(rows.every((r) => r.state === 'done')).toBe(true);
  });

  it('treats a null payload as a full board of upcoming stations', () => {
    const rows = deriveScorecardRows(null);
    expect(rows).toHaveLength(16);
    expect(rows.every((r) => r.state === 'upcoming')).toBe(true);
    expect(rows.every((r) => r.actualSeconds === null)).toBe(true);
  });

  it('prefers station_name over station_index when they disagree', () => {
    const metrics: WorkoutMetrics = {
      ...MOCK_HYROX_METRICS,
      station_name: 'rowing',
      station_index: 2,
      station_splits: {},
    };
    expect(currentStationIndex(metrics)).toBe(9);
    expect(deriveScorecardRows(metrics)[9].state).toBe('current');
  });

  it('falls back to station_index for an unrecognised station name', () => {
    const metrics: WorkoutMetrics = {
      ...MOCK_HYROX_METRICS,
      station_name: 'mystery_station',
      station_index: 4,
    };
    expect(currentStationIndex(metrics)).toBe(4);
  });

  it('sums the goals across the whole race', () => {
    const rows = deriveScorecardRows(MOCK_HYROX_METRICS);
    const expected = rows.reduce((sum, r) => sum + (r.goalSeconds ?? 0), 0);
    expect(totalGoalSeconds(rows)).toBe(expected);
  });
});
