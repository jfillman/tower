import { render, screen } from '@testing-library/react';
import { RolloutDurationPanel } from './panels';

const base = { loading: false, sourceLabel: 'prometheus on hub', windowDays: 30 };

describe('RolloutDurationPanel', () => {
  it('says the query failed', () => {
    render(<RolloutDurationPanel {...base} error="HTTP 503" />);
    expect(screen.getByText(/unavailable: prometheus on hub did not answer \(HTTP 503\)/)).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('does not take an empty answer as no rollout finished', () => {
    const { container } = render(<RolloutDurationPanel {...base} rows={[]} />);
    expect(screen.getByText(/No rollout durations to show from prometheus on hub for the last 30 days/)).toBeTruthy();
    expect(container.textContent).toMatch(/first of each status after a controller restart is not counted/);
    expect(container.textContent).not.toMatch(/no rollout finished/);
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('shows p50 and p95 by status, and names the source instead of claiming the whole fleet', () => {
    const { container } = render(
      <RolloutDurationPanel {...base} rows={[{ status: 'Promoted', p50Seconds: 60, p95Seconds: 300 }, { status: 'Aborted', p50Seconds: 30 }]} />,
    );
    const cells = screen.getAllByRole('row').slice(1).map(r => [...r.querySelectorAll('td')].map(td => td.textContent));
    expect(cells).toEqual([['Promoted', '60s', '5m'], ['Aborted', '30s', '—']]);
    expect(container.textContent).toMatch(/only for clusters whose Argo Rollouts metrics reach prometheus on hub/);
    expect(container.textContent).not.toMatch(/whole-fleet/i);
  });

  it('keeps the last numbers with a stale note when a later query fails', () => {
    render(<RolloutDurationPanel {...base} rows={[{ status: 'Promoted', p50Seconds: 60 }]} error="HTTP 503" stale="stale since 10:00" />);
    expect(screen.getByText('stale since 10:00')).toBeTruthy();
    expect(screen.getByText('Promoted')).toBeTruthy();
  });
});
