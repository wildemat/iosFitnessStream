import type { Meta, StoryObj } from '@storybook/react';
import { HyroxScorecardOverlay } from './HyroxScorecardOverlay';
import { MOCK_HYROX_METRICS } from '../../types/metrics';
import type { StationSplit, WorkoutMetrics } from '../../types/metrics';
import { HYROX_STATION_ORDER, STATION_CARDS } from '../CurrentStationOverlay/stationCards';

const meta = {
  title: 'Overlays/HyroxScorecardOverlay',
  component: HyroxScorecardOverlay,
  tags: ['autodocs'],
} satisfies Meta<typeof HyroxScorecardOverlay>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Fills every station with an actual a few seconds either side of its goal. */
function finishedRace(): WorkoutMetrics {
  const splits: Record<string, StationSplit> = {};
  let total = 0;

  HYROX_STATION_ORDER.forEach((station, i) => {
    const card = STATION_CARDS[station];
    const goal = card.defaultGoal ?? 300;
    // Alternate side of the goal so the story shows both colours
    const actual = goal + (i % 3 === 0 ? -8.6 : i % 3 === 1 ? 11.2 : 2.4);
    total += actual;
    splits[station] = { name: card.title, custom_name: card.title, goal, actual };
  });

  return {
    ...MOCK_HYROX_METRICS,
    total_time: total,
    elapsed_seconds: total,
    station_time: 0,
    station_name: 'wall_balls',
    station_custom_name: 'Wall Balls',
    station_index: HYROX_STATION_ORDER.length - 1,
    station_goal_time: STATION_CARDS.wall_balls.defaultGoal,
    station_splits: splits,
  };
}

export const Empty: Story = {
  args: { metrics: null },
};

export const StartOfRace: Story = {
  args: {
    metrics: {
      ...MOCK_HYROX_METRICS,
      total_time: 42.3,
      elapsed_seconds: 42,
      station_time: 42.3,
      station_name: 'run_1',
      station_custom_name: 'Opening Run',
      station_index: 0,
      station_goal_time: 330,
      station_splits: {},
    },
  },
};

export const MidRace: Story = {
  args: { metrics: MOCK_HYROX_METRICS },
};

export const MidRaceTransparent: Story = {
  args: { metrics: MOCK_HYROX_METRICS, transparent: true },
};

export const RaceComplete: Story = {
  args: { metrics: finishedRace() },
};
