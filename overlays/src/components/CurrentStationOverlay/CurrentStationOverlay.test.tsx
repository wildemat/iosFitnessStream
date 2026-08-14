import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { CurrentStationOverlay } from './CurrentStationOverlay';
import { STATION_CARDS } from './stationCards';
import { MOCK_HYROX_METRICS } from '../../types/metrics';

const render = (ui: React.ReactElement) => renderToStaticMarkup(ui);

describe('CurrentStationOverlay', () => {
  it('shows name, details, goal and station clock for the current station', () => {
    const html = render(<CurrentStationOverlay metrics={MOCK_HYROX_METRICS} />);
    expect(html).toContain('Sled Pull');
    expect(html).toContain(STATION_CARDS.sled_pull.details);
    expect(html).toContain('4:00'); // 240 s goal
    expect(html).toContain('1:18'); // 78.5 s on the clock
  });

  it('shows current-segment pace for a live run once the wire reports one', () => {
    const html = render(
      <CurrentStationOverlay
        metrics={{
          ...MOCK_HYROX_METRICS,
          station_name: 'run_4',
          station_custom_name: '',
          station_goal_time: 330,
          station_pace_min_per_km: 5.75, // 5:45 /km
        }}
      />,
    );
    expect(html).toContain('5:45 /km');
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
    expect(html).toContain(STATION_CARDS.wall_balls.details);
  });

  it('renders an empty state when the payload carries no station', () => {
    const html = render(<CurrentStationOverlay metrics={null} />);
    expect(html).toContain('No station');
  });
});
