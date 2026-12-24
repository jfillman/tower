import { StatusChip, Tooltip, type StatusTone } from './ui';
import { formatSeconds, releaseTiming, type ReleaseDuration } from './releaseTiming';

const NOT_RECORDED = 'not recorded';

function completionTone(status: string): StatusTone {
  const s = status.toLowerCase();
  if (s === 'promoted' || s === 'healthy') return 'ok';
  if (s === 'aborted' || s === 'degraded') return 'bad';
  return 'neutral';
}

/**
 * A release's total, progressing and waiting-on-approval times as status chips (they say what state the release's time
 * is in; nothing here is clickable). A release whose duration glidepath-api has not recorded says "not recorded", never
 * "0s". `duration` undefined means not read: nothing is shown.
 */
export function ReleaseTiming({ duration }: { duration: ReleaseDuration | null | undefined }) {
  if (duration === undefined) return null;
  const v = releaseTiming(duration);
  if (!v.recorded) {
    return (
      <Tooltip title="glidepath-api has recorded no timing for this release here. Releases from before Argo Rollouts 1.11 have none.">
        <StatusChip tone="neutral">Timing {NOT_RECORDED}</StatusChip>
      </Tooltip>
    );
  }
  // Total and progressing need a finish, so a running rollout says so. The manual pause is reported on its own.
  const unfinished = v.inProgress ? 'running' : NOT_RECORDED;
  const part = (label: string, sec: number | undefined, tone: StatusTone, hint: string, missing = NOT_RECORDED) => (
    <Tooltip title={hint}>
      <StatusChip tone={tone}>
        {label} {sec === undefined ? missing : formatSeconds(sec)}
      </StatusChip>
    </Tooltip>
  );
  return (
    <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: 6 }} aria-label="Release timing">
      {part('Total', v.totalSeconds, v.inProgress ? 'info' : 'neutral', 'Rollout start to finish.', unfinished)}
      {part('Progressing', v.progressingSeconds, 'info', 'Total time minus manual pause: the rollout was moving.', unfinished)}
      {part(
        'Waiting on approval',
        v.waitingSeconds,
        v.waitingSeconds ? 'warn' : 'neutral',
        'Manual-pause time: the rollout waited on a person.',
      )}
      {v.completionStatus && <StatusChip tone={completionTone(v.completionStatus)}>{v.completionStatus}</StatusChip>}
    </span>
  );
}
