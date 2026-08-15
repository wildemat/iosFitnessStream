import type { Meta, StoryObj } from '@storybook/react';
import { CurrentStationOverlay } from './CurrentStationOverlay';
import { MOCK_HYROX_METRICS } from '../../types/metrics';

const meta = {
  title: 'Overlays/CurrentStationOverlay',
  component: CurrentStationOverlay,
  tags: ['autodocs'],
} satisfies Meta<typeof CurrentStationOverlay>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {
  args: { metrics: null },
};

export const NotAHyroxWorkout: Story = {
  args: { metrics: { ...MOCK_HYROX_METRICS, workout_type: 'Running', station_name: undefined } },
};

export const MidRaceSledPull: Story = {
  args: { metrics: MOCK_HYROX_METRICS },
};

export const MidRaceTransparent: Story = {
  args: { metrics: MOCK_HYROX_METRICS, transparent: true },
};

export const RunStationPaceGoal: Story = {
  args: {
    metrics: {
      ...MOCK_HYROX_METRICS,
      station_name: 'run_4',
      station_custom_name: '',
      station_index: 6,
      station_goal_time: 330,
      station_time: 141,
    },
  },
};

export const OverGoal: Story = {
  args: {
    metrics: {
      ...MOCK_HYROX_METRICS,
      station_name: 'wall_balls',
      station_custom_name: 'Wall Balls',
      station_index: 15,
      station_goal_time: 330,
      station_time: 412,
    },
  },
};

export const CustomStationName: Story = {
  args: {
    metrics: {
      ...MOCK_HYROX_METRICS,
      station_name: 'burpee_broad_jumps',
      station_custom_name: 'The Bad One',
      station_index: 7,
      station_goal_time: 300,
      station_time: 96,
    },
  },
};
