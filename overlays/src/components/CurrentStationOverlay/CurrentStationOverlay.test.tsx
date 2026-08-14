import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { CurrentStationOverlay } from './CurrentStationOverlay';
import { MOCK_HYROX_METRICS } from '../../types/metrics';

const render = (ui: React.ReactElement) => renderToStaticMarkup(ui);

describe('CurrentStationOverlay', () => {
  it('shows name, details, goal and station clock for the current station', () => {
    const html = render(<CurrentStationOverlay metrics={MOCK_HYROX_METRICS} />);
    expect(html).toContain('Sled Pull');
    expect(html).toContain('225lb - 50 meters');
    expect(html).toContain('4:00'); // 240 s goal
    expect(html).toContain('1:18'); // 78.5 s on the clock
  });

  it('formats run goals as pace', () => {
    const html = render(
      <CurrentStationOverlay
        metrics={{
          ...MOCK_HYROX_METRICS,
          station_name: 'run_4',
          station_custom_name: '',
          station_goal_time: 330,
        }}
      />,
    );
    expect(html).toContain('5:30 /km');
    expect(html).toContain('1km Run');
  });

  it('falls back to the card title when the athlete has no custom name', () => {
    const html = render(
      <CurrentStationOverlay
        metrics={{ ...MOCK_HYROX_METRICS, station_name: 'wall_balls', station_custom_name: '' }}
      />,
    );
    expect(html).toContain('Wall Balls');
    expect(html).toContain('100 reps - 14lb');
  });

  it('renders an empty state when the payload carries no station', () => {
    const html = render(<CurrentStationOverlay metrics={null} />);
    expect(html).toContain('No station');
  });
});
