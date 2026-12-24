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

export interface ReleaseTimingView {
  /** False when glidepath-api has no duration for the release (before Argo Rollouts 1.11): show "not recorded". */
  recorded: boolean;
  /** Seconds from start to finish; undefined while the rollout is still running. */
  totalSeconds?: number;
  /** Total minus manual pause. */
  progressingSeconds?: number;
  /** Manual-pause time: waiting on approval. */
  waitingSeconds?: number;
  inProgress: boolean;
  completionStatus?: string;
}

/** The timing to show for a record's `duration`; null, undefined or one with no start is "not recorded", never zero. */
export function releaseTiming(duration: ReleaseDuration | null | undefined): ReleaseTimingView {
  if (!duration || !duration.startedAt) return { recorded: false, inProgress: false };
  const started = Date.parse(duration.startedAt);
  if (Number.isNaN(started)) return { recorded: false, inProgress: false };
  const finished = duration.finishedAt ? Date.parse(duration.finishedAt) : NaN;
  const done = !Number.isNaN(finished);
  const totalSeconds = done ? Math.max(0, Math.round((finished - started) / 1000)) : undefined;
  const waitingSeconds = typeof duration.manualPauseSeconds === 'number' ? duration.manualPauseSeconds : undefined;
  const progressingSeconds =
    totalSeconds !== undefined && waitingSeconds !== undefined ? Math.max(0, totalSeconds - waitingSeconds) : undefined;
  return {
    recorded: true,
    totalSeconds,
    progressingSeconds,
    waitingSeconds,
    // The outcome can be known before finishedAt is, so a rollout with one is no longer running.
    inProgress: !done && !duration.completionStatus,
    completionStatus: duration.completionStatus ?? undefined,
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
export interface ReleaseTimingEntry {
  imageTag: string;
  env: string;
  cluster: string;
  prCreatedAt: string;
  duration: ReleaseDuration | null;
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
        duration: parseReleaseDuration(record?.duration),
      },
    ];
  });
}

/**
 * The timing of one image in one environment, from its newest record there. undefined: the records are not read, so show
 * nothing. null: they are, and glidepath-api has no timing for it, so say "not recorded".
 */
export function timingFor(
  entries: ReleaseTimingEntry[] | undefined,
  tag: string | undefined,
  env: string | undefined,
  cluster?: string,
): ReleaseDuration | null | undefined {
  if (!entries || !tag || !env) return undefined;
  const newest = entries
    .filter(e => e.imageTag === tag && e.env.toLowerCase() === env.toLowerCase())
    .filter(e => !cluster || !e.cluster || e.cluster === cluster)
    .sort((a, b) => b.prCreatedAt.localeCompare(a.prCreatedAt))[0];
  return newest?.duration ?? null;
}

/** The deployment a release's list row times: the furthest Flight environment it reached, else its last one. */
export function furthestDeployment<T extends { env: string }>(deployments: T[], flightEnvs?: string[]): T | undefined {
  for (const env of [...(flightEnvs ?? [])].reverse()) {
    const found = deployments.find(d => d.env.toLowerCase() === env.toLowerCase());
    if (found) return found;
  }
  return deployments[deployments.length - 1];
}
