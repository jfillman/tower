import { EmptyNote, StatusChip, Tooltip, type StatusTone } from './ui';
import { relativeTime } from './shared/format';
import { formatSeconds, releaseTiming, type RecordTiming } from './releaseTimingData';
import type { ReleaseDurations } from './useReleaseDurations';

// The controller's CompletionStatus values (Argo Rollouts 1.11). Superseded, RolledBack and FastRolledBack are neutral.
function completionTone(status: string): StatusTone {
  if (status === 'Promoted' || status === 'FastPromoted') return 'ok';
  if (status === 'Aborted') return 'bad';
  return 'neutral';
}

/** The waiting-on-approval chip's text and hint. Before a finish the time holds only the pauses that have ended. */
function waitingPart(seconds: number | undefined, inProgress: boolean, ended: boolean): { text: string; hint: string } {
  if (inProgress) {
    return {
      text: seconds === undefined ? 'known once a pause ends' : `${formatSeconds(seconds)} so far`,
      hint: 'Manual-pause time: the rollout waited on a person. A pause is added when it ends, so one going on now is not counted yet.',
    };
  }
  if (ended) {
    return {
      text: seconds === undefined ? 'not recorded' : `at least ${formatSeconds(seconds)}`,
      hint: 'Manual-pause time: the rollout waited on a person. A pause still open when the release ended is not counted.',
    };
  }
  return { text: formatSeconds(seconds ?? 0), hint: 'Manual-pause time: the rollout waited on a person.' };
}

/**
 * A release's total, progressing and waiting-on-approval times as status chips (they say what state the release's time
 * is in; nothing here is clickable). Blue while the rollout runs, neutral once it is over. Waiting is never amber: the
 * record does not say whether a pause is going on now. A release without a start says "not started", "sync failed" or
 * "not recorded", never "0s". `timing` undefined means not read: nothing is shown.
 */
export function ReleaseTiming({ timing }: { timing: RecordTiming | null | undefined }) {
  if (timing === undefined) return null;
  const v = releaseTiming(timing);
  if (!v.recorded) {
    let text = 'Timing not recorded';
    let hint =
      'glidepath-api has recorded no timing for this release here. Releases from before Argo Rollouts 1.11 have none.';
    if (v.notStarted) {
      text = 'Timing: not started';
      hint = "This release's rollout has not started here, so there is no time to show.";
    } else if (v.syncFailed) {
      text = 'Timing not known: sync failed';
      hint = "Argo CD's sync of this release failed, and no timing is known for it.";
    }
    return (
      <Tooltip title={hint}>
        <StatusChip tone="neutral">{text}</StatusChip>
      </Tooltip>
    );
  }
  const tone: StatusTone = v.inProgress ? 'info' : 'neutral';
  // Total and progressing need a finish. A release replaced mid-rollout never gets one.
  const unfinished = v.inProgress ? 'running' : 'no finish recorded';
  const waiting = waitingPart(v.waitingSeconds, v.inProgress, v.endedAs !== undefined);
  return (
    <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: 6 }} role="group" aria-label="Release timing">
      <Tooltip title="Rollout start to finish.">
        <StatusChip tone={tone}>Total {v.totalSeconds === undefined ? unfinished : formatSeconds(v.totalSeconds)}</StatusChip>
      </Tooltip>
      <Tooltip title="Total time minus manual pause: the rollout was moving. Known once the rollout finishes.">
        <StatusChip tone={tone}>
          Progressing {v.progressingSeconds === undefined ? unfinished : formatSeconds(v.progressingSeconds)}
        </StatusChip>
      </Tooltip>
      <Tooltip title={waiting.hint}>
        <StatusChip tone="neutral">Waiting on approval {waiting.text}</StatusChip>
      </Tooltip>
      {v.completionStatus && <StatusChip tone={completionTone(v.completionStatus)}>{v.completionStatus}</StatusChip>}
      {!v.completionStatus && v.endedAs && <StatusChip tone="neutral">{v.endedAs}</StatusChip>}
    </span>
  );
}

/** Says a timing read failed: nothing could be read, or what is shown is old. Nothing when the last read worked. */
export function ReleaseTimingNote({ timings }: { timings: ReleaseDurations }) {
  if (!timings.error) return null;
  return (
    <EmptyNote>
      {timings.updatedAt === undefined
        ? `Couldn't load release timing: ${timings.error}`
        : `Release timing is stale, last read ${relativeTime(new Date(timings.updatedAt))}: ${timings.error}`}
    </EmptyNote>
  );
}
