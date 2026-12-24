// Release timing (RO-6): how long a release's rollout took, split into time progressing and time waiting on approval.
// The values come from glidepath-api only (its release record's `duration`, the Argo Rollouts 1.11
// `status.duration` the relay stored); Tower never derives them from Kubernetes or a clock. glidepath-api keeps one
// record, and so one timing, per environment and cluster a release went to.
import { imageTag } from './types';

/** glidepath-api's `duration` on a release record. Every field is null until the controller has reported it. */
export interface ReleaseDuration {
  startedAt: string | null;
  finishedAt: string | null;
  manualPauseSeconds: number | null;
  /** The Rollout's own word for the outcome, for example `Promoted` or `Aborted`. */
  completionStatus: string | null;
}

/** One release record's timing, with the record's own state: the duration alone cannot say a release was replaced. */
export interface RecordTiming {
  /** The state glidepath keeps on the record (its docs/admin/release-state.md); undefined when it sent none. */
  state?: string;
  duration: ReleaseDuration | null;
}

// glidepath's terminal states (the relay's reducer.go). A release replaced mid-rollout ends here without a finishedAt:
// the Rollout's later facts belong to the release that replaced it.
const ENDED_STATES = new Set(['healthy', 'aborted', 'degraded', 'superseded', 'rolled-back', 'closed']);

// States of a record whose rollout has not started: its PR is open, merged or closed unmerged, or Argo CD could not
// apply it.
const NOT_STARTED_STATES = new Set(['proposed', 'merged', 'closed', 'sync-failed']);

export interface ReleaseTimingView {
  /** False when there is no start to measure from: show "not started" or "not recorded", never a time. */
  recorded: boolean;
  /** With `recorded` false: the release's rollout has not started, so there is nothing to record yet. */
  notStarted: boolean;
  /** Seconds from start to finish; undefined without a finish. */
  totalSeconds?: number;
  /** Total minus manual pause; undefined without a finish. */
  progressingSeconds?: number;
  /** Manual-pause time: waiting on approval. Without a finish it holds only the pauses that have ended. */
  waitingSeconds?: number;
  inProgress: boolean;
  completionStatus?: string;
  /** The record's state, when it ended the release and the controller reported no finish. */
  endedAs?: string;
}

function startOf(duration: ReleaseDuration | null | undefined): number | undefined {
  const started = duration?.startedAt ? Date.parse(duration.startedAt) : NaN;
  return Number.isNaN(started) ? undefined : started;
}

/** The timing to show for a record; one with no start has no times ("not started" or "not recorded"), never zero. */
export function releaseTiming(timing: RecordTiming | null | undefined): ReleaseTimingView {
  const duration = timing?.duration;
  const state = timing?.state ?? '';
  const started = startOf(duration);
  if (!duration || started === undefined) {
    return { recorded: false, notStarted: NOT_STARTED_STATES.has(state), inProgress: false };
  }
  const finished = duration.finishedAt ? Date.parse(duration.finishedAt) : NaN;
  const done = !Number.isNaN(finished);
  const totalSeconds = done ? Math.max(0, Math.round((finished - started) / 1000)) : undefined;
  // The controller sets the pause total when a pause ends and leaves it unset when there was none, so once the rollout
  // has finished, unset means no pause. Before that it is unknown: a pause may be going on now.
  const waitingSeconds = duration.manualPauseSeconds ?? (done ? 0 : undefined);
  const progressingSeconds =
    totalSeconds !== undefined && waitingSeconds !== undefined ? Math.max(0, totalSeconds - waitingSeconds) : undefined;
  return {
    recorded: true,
    notStarted: false,
    totalSeconds,
    progressingSeconds,
    waitingSeconds,
    // finishedAt is the end, not completionStatus: a rollback has its status while it is still rolling out.
    inProgress: !done && !ENDED_STATES.has(state),
    completionStatus: duration.completionStatus ?? undefined,
    endedAs: !done && ENDED_STATES.has(state) ? state : undefined,
  };
}

/** "45s", "12m 3s", "2h 5m": whole units, no zero tail. */
export function formatSeconds(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (s < 3600) return s % 60 ? `${m}m ${s % 60}s` : `${m}m`;
  const h = Math.floor(s / 3600);
  const rm = m % 60;
  return rm ? `${h}h ${rm}m` : `${h}h`;
}

/** Reads the `duration` of an API/record payload defensively: anything that is not an object is no duration. */
export function parseReleaseDuration(raw: unknown): ReleaseDuration | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' && v ? v : null);
  return {
    startedAt: str(o.startedAt),
    finishedAt: str(o.finishedAt),
    manualPauseSeconds: typeof o.manualPauseSeconds === 'number' ? o.manualPauseSeconds : null,
    completionStatus: str(o.completionStatus),
  };
}

/** One glidepath-api release record: which image it released where, and its timing. */
export interface ReleaseTimingEntry extends RecordTiming {
  imageTag: string;
  env: string;
  cluster: string;
  prCreatedAt: string;
}

/** Reads the backend's GET /release-timing: `releases` are glidepath-api's records (`{ name, data, duration }`). */
export function parseReleaseTimings(body: unknown): ReleaseTimingEntry[] | undefined {
  const releases = (body as { releases?: unknown } | null | undefined)?.releases;
  if (!Array.isArray(releases)) return undefined;
  return releases.flatMap(r => {
    const record = r as { data?: Record<string, string>; duration?: unknown } | null;
    const data = record?.data;
    if (!data?.image || !data.env) return [];
    return [
      {
        imageTag: imageTag(data.image),
        env: data.env,
        cluster: data.cluster ?? '',
        prCreatedAt: data.prCreatedAt ?? '',
        state: data.state || undefined,
        duration: parseReleaseDuration(record?.duration),
      },
    ];
  });
}

/**
 * The timing of one image in one environment: its newest record there that started. A newer record that never ran (its
 * PR open, just merged or closed) does not hide the earlier run's times. With none started, a record that ran
 * unrecorded comes before one that has not run. undefined: the records are not read, so show nothing. null: they are,
 * and there is none for it.
 */
export function timingFor(
  entries: ReleaseTimingEntry[] | undefined,
  tag: string | undefined,
  env: string | undefined,
  cluster?: string,
): RecordTiming | null | undefined {
  if (!entries || !tag || !env) return undefined;
  const records = entries
    .filter(e => e.imageTag === tag && e.env.toLowerCase() === env.toLowerCase())
    .filter(e => !cluster || !e.cluster || e.cluster === cluster)
    .sort((a, b) => b.prCreatedAt.localeCompare(a.prCreatedAt));
  return (
    records.find(e => startOf(e.duration) !== undefined) ??
    records.find(e => !NOT_STARTED_STATES.has(e.state ?? '')) ??
    records[0] ??
    null
  );
}

/** The deployment a release's list row times: the furthest Flight environment it reached, else its last one. */
export function furthestDeployment<T extends { env: string }>(deployments: T[], flightEnvs?: string[]): T | undefined {
  for (const env of [...(flightEnvs ?? [])].reverse()) {
    const found = deployments.find(d => d.env.toLowerCase() === env.toLowerCase());
    if (found) return found;
  }
  return deployments[deployments.length - 1];
}
