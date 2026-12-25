// Rollout duration on the Ops Wall (RO-6): p50 and p95 of Argo Rollouts 1.11's `rollout_duration_seconds`
// histogram, by its `status` label (the only label it has). It covers every rollout whose controller the queried
// Prometheus scrapes (by default the control-plane cluster's only), not one release: a release's own times come from
// glidepath-api. The series exist only once the rollouts controller's metrics are scraped (RO-2), so
// "no samples" is a normal state the panel explains, not an error.

export const ROLLOUT_DURATION_METRIC = 'rollout_duration_seconds';

export interface RolloutDurationQueries {
  p50: string;
  p95: string;
}

/**
 * Quantiles over the completions in the last `windowDays`, one series per status. increase() needs a series to exist
 * before it grows, so the first completion of each status after a controller restart is not counted: an empty answer
 * does not mean no rollout finished.
 */
export function rolloutDurationQueries(windowDays: number): RolloutDurationQueries {
  const q = (phi: number) =>
    `histogram_quantile(${phi}, sum by (le, status) (increase(${ROLLOUT_DURATION_METRIC}_bucket[${windowDays}d])))`;
  return { p50: q(0.5), p95: q(0.95) };
}

export interface RolloutDurationRow {
  status: string;
  p50Seconds?: number;
  p95Seconds?: number;
}

export interface RolloutDurationSample {
  metric: Record<string, string>;
  value: number;
}

/** One row per status. NaN (an empty histogram) and missing series are dropped: no samples is an empty list. */
export function buildRolloutDurationRows(p50: RolloutDurationSample[], p95: RolloutDurationSample[]): RolloutDurationRow[] {
  const rows = new Map<string, RolloutDurationRow>();
  const put = (samples: RolloutDurationSample[], key: 'p50Seconds' | 'p95Seconds') =>
    samples.forEach(s => {
      if (!Number.isFinite(s.value)) return;
      const status = s.metric.status || 'unknown';
      rows.set(status, { ...(rows.get(status) ?? { status }), [key]: s.value });
    });
  put(p50, 'p50Seconds');
  put(p95, 'p95Seconds');
  return [...rows.values()].sort((a, b) => a.status.localeCompare(b.status));
}
