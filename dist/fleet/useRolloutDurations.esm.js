import { useCallback } from 'react';
import { useApi, discoveryApiRef, fetchApiRef } from '@backstage/core-plugin-api';
import { k8sProxyGet } from '../k8sProxy.esm.js';
import { prometheusProxyPath } from '../usePrometheusQuery.esm.js';
import { buildRolloutDurationRows, rolloutDurationQueries } from './rolloutDuration.esm.js';
import { useDoraSource } from './useDoraMetrics.esm.js';
import { usePolled } from './usePolled.esm.js';

const POLL_MS = 5 * 6e4;
function useRolloutDurations(windowDays) {
  const discoveryApi = useApi(discoveryApiRef);
  const fetchApi = useApi(fetchApiRef);
  const source = useDoraSource();
  const fetcher = useCallback(async () => {
    if (!source.cluster) throw new Error("no cluster to query: set tower.dora.metrics.cluster or tower.controlPlaneCluster");
    const q = rolloutDurationQueries(windowDays);
    const instant = async (query) => {
      const res = await k8sProxyGet(
        discoveryApi,
        fetchApi,
        source.cluster,
        prometheusProxyPath(`/api/v1/query?query=${encodeURIComponent(query)}`, source)
      );
      if (res.status !== "success" || !res.data) throw new Error(res.error ?? "query failed");
      return res.data.result.map((r) => ({ metric: r.metric, value: Number(r.value[1]) }));
    };
    const [p50, p95] = await Promise.all([instant(q.p50), instant(q.p95)]);
    return buildRolloutDurationRows(p50, p95);
  }, [windowDays, source, discoveryApi, fetchApi]);
  const polled = usePolled(`rollout-durations:${windowDays}:${source.cluster}/${source.service}`, fetcher, POLL_MS);
  return { ...polled, sourceLabel: `${source.service} on ${source.cluster || "no cluster"}` };
}

export { useRolloutDurations };
//# sourceMappingURL=useRolloutDurations.esm.js.map
