const ROLLOUT_DURATION_METRIC = "rollout_duration_seconds";
function rolloutDurationQueries(windowDays) {
  const q = (phi) => `histogram_quantile(${phi}, sum by (le, status) (increase(${ROLLOUT_DURATION_METRIC}_bucket[${windowDays}d])))`;
  return { p50: q(0.5), p95: q(0.95) };
}
function buildRolloutDurationRows(p50, p95) {
  const rows = /* @__PURE__ */ new Map();
  const put = (samples, key) => samples.forEach((s) => {
    if (!Number.isFinite(s.value)) return;
    const status = s.metric.status || "unknown";
    rows.set(status, { ...rows.get(status) ?? { status }, [key]: s.value });
  });
  put(p50, "p50Seconds");
  put(p95, "p95Seconds");
  return [...rows.values()].sort((a, b) => a.status.localeCompare(b.status));
}

export { ROLLOUT_DURATION_METRIC, buildRolloutDurationRows, rolloutDurationQueries };
//# sourceMappingURL=rolloutDuration.esm.js.map
