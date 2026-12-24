import { useCallback } from 'react';
import { discoveryApiRef, fetchApiRef, useApi } from '@backstage/core-plugin-api';
import { k8sProxyGet } from '../k8sProxy';
import { prometheusProxyPath, type RawPrometheusVector } from '../usePrometheusQuery';
import { buildRolloutDurationRows, rolloutDurationQueries, type RolloutDurationRow } from './rolloutDuration';
import { useDoraSource } from './useDoraMetrics';
import { usePolled, type Polled } from './usePolled';

// Rollout durations move on the scale of releases, like DORA.
const POLL_MS = 5 * 60_000;

/**
 * Fleet p50/p95 of rollout_duration_seconds by status, read through the same Prometheus path as the DORA panel
 * (`tower.dora.metrics`, else tower.controlPlaneCluster's own Prometheus). An answer with no series is `data: []`.
 */
export function useRolloutDurations(windowDays: number): Polled<RolloutDurationRow[]> & { sourceLabel: string } {
  const discoveryApi = useApi(discoveryApiRef);
  const fetchApi = useApi(fetchApiRef);
  const source = useDoraSource();

  const fetcher = useCallback(async () => {
    if (!source.cluster) throw new Error('no cluster to query: set tower.dora.metrics.cluster or tower.controlPlaneCluster');
    const q = rolloutDurationQueries(windowDays);
    const instant = async (query: string) => {
      const res = await k8sProxyGet<RawPrometheusVector>(
        discoveryApi,
        fetchApi,
        source.cluster,
        prometheusProxyPath(`/api/v1/query?query=${encodeURIComponent(query)}`, source),
      );
      if (res.status !== 'success' || !res.data) throw new Error(res.error ?? 'query failed');
      return res.data.result.map(r => ({ metric: r.metric, value: Number(r.value[1]) }));
    };
    const [p50, p95] = await Promise.all([instant(q.p50), instant(q.p95)]);
    return buildRolloutDurationRows(p50, p95);
  }, [windowDays, source, discoveryApi, fetchApi]);

  const polled = usePolled(`rollout-durations:${windowDays}:${source.cluster}/${source.service}`, fetcher, POLL_MS);
  return { ...polled, sourceLabel: `${source.service} on ${source.cluster || 'no cluster'}` };
}
