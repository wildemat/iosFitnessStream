import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { HyroxScorecardOverlay } from './HyroxScorecardOverlay';
import { MOCK_HYROX_METRICS } from '../../types/metrics';

describe('HyroxScorecardOverlay', () => {
  it('renders a row per station with the current one highlighted', () => {
    const html = renderToStaticMarkup(<HyroxScorecardOverlay metrics={MOCK_HYROX_METRICS} />);
    const rows = html.match(/scorecard__row scorecard__row--/g) ?? [];
    expect(rows).toHaveLength(16);
    expect(html.match(/scorecard__row--current/g)).toHaveLength(1);
  });

  it('shows banked actuals for completed stations', () => {
    const html = renderToStaticMarkup(<HyroxScorecardOverlay metrics={MOCK_HYROX_METRICS} />);
    expect(html).toContain('5:22 /km'); // run_1 actual, 322.4 s, formatted as pace
    expect(html).toContain('4:21'); // ski_erg actual, 261.4 s, formatted as time
  });

  it('shows the running total against the summed goal', () => {
    const html = renderToStaticMarkup(<HyroxScorecardOverlay metrics={MOCK_HYROX_METRICS} />);
    expect(html).toContain('Total');
    expect(html).toContain('25:33'); // total_time 1533.4 s
  });
});
