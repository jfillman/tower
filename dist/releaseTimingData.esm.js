import { imageTag } from './types.esm.js';

const ENDED_STATES = /* @__PURE__ */ new Set(["healthy", "aborted", "degraded", "superseded", "rolled-back", "closed"]);
const NOT_STARTED_STATES = /* @__PURE__ */ new Set(["proposed", "merged", "closed"]);
const STARTED_STATES = /* @__PURE__ */ new Set(["progressing", "healthy", "aborted", "degraded", "superseded", "rolled-back"]);
function startOf(duration) {
  const started = duration?.startedAt ? Date.parse(duration.startedAt) : NaN;
  return Number.isNaN(started) ? void 0 : started;
}
function releaseTiming(timing) {
  const duration = timing?.duration;
  const state = timing?.state ?? "";
  const started = startOf(duration);
  if (!duration || started === void 0) {
    return {
      recorded: false,
      notStarted: NOT_STARTED_STATES.has(state),
      syncFailed: state === "sync-failed",
      inProgress: false
    };
  }
  const finished = duration.finishedAt ? Date.parse(duration.finishedAt) : NaN;
  const done = !Number.isNaN(finished);
  const totalSeconds = done ? Math.max(0, Math.round((finished - started) / 1e3)) : void 0;
  const waitingSeconds = duration.manualPauseSeconds ?? (done ? 0 : void 0);
  const progressingSeconds = totalSeconds !== void 0 && waitingSeconds !== void 0 ? Math.max(0, totalSeconds - waitingSeconds) : void 0;
  let endedAs;
  if (!done && ENDED_STATES.has(state)) endedAs = state;
  else if (!done && timing?.replaced) endedAs = "replaced";
  return {
    recorded: true,
    notStarted: false,
    syncFailed: false,
    totalSeconds,
    progressingSeconds,
    waitingSeconds,
    // finishedAt is the end, not completionStatus: a rollback has its status while it is still rolling out.
    inProgress: !done && !endedAs,
    completionStatus: duration.completionStatus ?? void 0,
    endedAs
  };
}
function formatSeconds(sec) {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (s < 3600) return s % 60 ? `${m}m ${s % 60}s` : `${m}m`;
  const h = Math.floor(s / 3600);
  const rm = m % 60;
  return rm ? `${h}h ${rm}m` : `${h}h`;
}
function parseReleaseDuration(raw) {
  if (!raw || typeof raw !== "object") return null;
  const o = raw;
  const str = (v) => typeof v === "string" && v ? v : null;
  return {
    startedAt: str(o.startedAt),
    finishedAt: str(o.finishedAt),
    manualPauseSeconds: typeof o.manualPauseSeconds === "number" ? o.manualPauseSeconds : null,
    completionStatus: str(o.completionStatus)
  };
}
function parseReleaseTimings(body) {
  const releases = body?.releases;
  if (!Array.isArray(releases)) return void 0;
  return releases.flatMap((r) => {
    const record = r;
    const data = record?.data;
    if (!data?.image || !data.env) return [];
    return [
      {
        imageTag: imageTag(data.image),
        env: data.env,
        cluster: data.cluster ?? "",
        prCreatedAt: data.prCreatedAt ?? "",
        prUrl: data.prUrl || void 0,
        state: data.state || void 0,
        duration: parseReleaseDuration(record?.duration)
      }
    ];
  });
}
const sameTarget = (e, env, cluster) => e.env.toLowerCase() === env.toLowerCase() && (!cluster || !e.cluster || e.cluster === cluster);
const hasStarted = (e) => startOf(e.duration) !== void 0 || STARTED_STATES.has(e.state ?? "");
function ranAfter(e, record) {
  const a = startOf(e.duration);
  const b = startOf(record.duration);
  if (a !== void 0 && b !== void 0 && a !== b) return a > b;
  return Boolean(record.prCreatedAt) && e.prCreatedAt > record.prCreatedAt;
}
function timingFor(entries, tag, env, cluster, inFlight) {
  if (!entries || !tag || !env) return void 0;
  const records = entries.filter((e) => e.imageTag === tag && sameTarget(e, env, cluster)).sort((a, b) => b.prCreatedAt.localeCompare(a.prCreatedAt));
  let record;
  if (inFlight?.prUrl) {
    const prUrl = inFlight.prUrl.toLowerCase();
    record = records.find((e) => e.prUrl?.toLowerCase() === prUrl);
    if (!record) return void 0;
  } else if (!inFlight) {
    record = records.filter(hasStarted).reduce((last, e) => last && !ranAfter(e, last) ? last : e, void 0) ?? records.find((e) => !NOT_STARTED_STATES.has(e.state ?? ""));
  }
  record ??= records[0];
  if (!record) return null;
  const replaced = entries.some((e) => sameTarget(e, record.env, record.cluster) && hasStarted(e) && ranAfter(e, record));
  return { ...record, replaced };
}
function furthestDeployment(deployments, flightEnvs) {
  for (const env of [...flightEnvs ?? []].reverse()) {
    const found = deployments.find((d) => d.env.toLowerCase() === env.toLowerCase());
    if (found) return found;
  }
  return deployments[deployments.length - 1];
}

export { formatSeconds, furthestDeployment, parseReleaseDuration, parseReleaseTimings, releaseTiming, timingFor };
//# sourceMappingURL=releaseTimingData.esm.js.map
