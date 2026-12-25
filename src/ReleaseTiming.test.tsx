import { render, screen } from '@testing-library/react';
import { ReleaseRecordList } from './ReleaseRecordList';
import { ReleaseTiming, ReleaseTimingNote } from './ReleaseTiming';
import {
  formatSeconds,
  furthestDeployment,
  parseReleaseDuration,
  parseReleaseTimings,
  releaseTiming,
  timingFor,
  type ReleaseDuration,
} from './releaseTimingData';
import type { ReleaseRecord } from './useReleaseRecords';
import { buildRolloutDurationRows, rolloutDurationQueries } from './fleet/rolloutDuration';

const full = {
  startedAt: '2026-12-01T10:00:00Z',
  finishedAt: '2026-12-01T10:12:03Z',
  manualPauseSeconds: 123,
  completionStatus: 'Promoted',
};
const running = { ...full, finishedAt: null, manualPauseSeconds: null, completionStatus: null };

const timed = (duration: ReleaseDuration | null, state?: string) => ({ duration, state });
const tones = (container: HTMLElement) =>
  [...container.querySelectorAll('span')].map(c => /-(ok|warn|bad|info|neutral)-/.exec(c.className)?.[1]).filter(Boolean);

describe('release timing', () => {
  it('shows total, progressing (total minus manual pause) and waiting for a record with all four fields', () => {
    expect(releaseTiming(timed(full, 'healthy'))).toMatchObject({
      recorded: true,
      totalSeconds: 723,
      progressingSeconds: 600,
      waitingSeconds: 123,
      inProgress: false,
      completionStatus: 'Promoted',
    });
    render(<ReleaseTiming timing={timed(full, 'healthy')} />);
    expect(screen.getByText('Total 12m 3s')).toBeTruthy();
    expect(screen.getByText('Progressing 10m')).toBeTruthy();
    expect(screen.getByText('Waiting on approval 2m 3s')).toBeTruthy();
    expect(screen.getByText('Promoted')).toBeTruthy();
  });

  it('says "not recorded", never 0s, for a release whose duration is null (before Argo Rollouts 1.11)', () => {
    const { container } = render(<ReleaseTiming timing={timed(null, 'healthy')} />);
    expect(screen.getByText('Timing not recorded')).toBeTruthy();
    expect(container.textContent).not.toMatch(/0s/);
    // A duration object with no start is the same: nothing to measure from.
    expect(releaseTiming(timed({ ...full, startedAt: null }, 'healthy'))).toMatchObject({ recorded: false, notStarted: false });
    // So is no record at all.
    expect(releaseTiming(null)).toMatchObject({ recorded: false, notStarted: false });
  });

  it('shows nothing while the duration is not read yet (undefined)', () => {
    const { container } = render(<ReleaseTiming timing={undefined} />);
    expect(container.textContent).toBe('');
  });

  it('shows an aborted completionStatus as a failed chip', () => {
    render(<ReleaseTiming timing={timed({ ...full, completionStatus: 'Aborted' }, 'aborted')} />);
    const chip = screen.getByText('Aborted');
    expect(chip).toBeTruthy();
    expect(chip.className).toMatch(/bad/);
  });

  it('takes no reported pause on a finished rollout as none: 0s waiting, progressing is the total', () => {
    render(<ReleaseTiming timing={timed({ ...full, manualPauseSeconds: null }, 'healthy')} />);
    expect(screen.getByText('Total 12m 3s')).toBeTruthy();
    expect(screen.getByText('Progressing 12m 3s')).toBeTruthy();
    expect(screen.getByText('Waiting on approval 0s')).toBeTruthy();
  });

  it('never says "not recorded" for a running rollout, nor shows its pause time as final', () => {
    const { container, rerender } = render(<ReleaseTiming timing={timed(running, 'progressing')} />);
    expect(screen.getByText('Total running')).toBeTruthy();
    expect(screen.getByText('Progressing running')).toBeTruthy();
    expect(screen.getByText('Waiting on approval known once a pause ends')).toBeTruthy();
    expect(container.textContent).not.toMatch(/not recorded/);

    rerender(<ReleaseTiming timing={timed({ ...running, manualPauseSeconds: 123 }, 'progressing')} />);
    expect(screen.getByText('Progressing running')).toBeTruthy();
    expect(screen.getByText('Waiting on approval 2m 3s so far')).toBeTruthy();
  });

  it.each(['superseded', 'rolled-back', 'closed'])('does not call a %s release without a finish running', state => {
    const { container, rerender } = render(<ReleaseTiming timing={timed(running, state)} />);
    expect(releaseTiming(timed(running, state)).inProgress).toBe(false);
    expect(container.textContent).not.toMatch(/running|so far|known once/);
    expect(screen.getByText('Total no finish recorded')).toBeTruthy();
    expect(screen.getByText('Waiting on approval not recorded')).toBeTruthy();
    expect(screen.getByText(state)).toBeTruthy();

    rerender(<ReleaseTiming timing={timed({ ...running, manualPauseSeconds: 60 }, state)} />);
    expect(screen.getByText('Waiting on approval at least 1m')).toBeTruthy();
  });

  it('keeps a RolledBack rollout running until it has a finish', () => {
    const rolling = { ...running, completionStatus: 'RolledBack' };
    expect(releaseTiming(timed(rolling, 'progressing')).inProgress).toBe(true);
    render(<ReleaseTiming timing={timed(rolling, 'progressing')} />);
    expect(screen.getByText('Total running')).toBeTruthy();
    expect(screen.getByText('RolledBack')).toBeTruthy();
  });

  it('says "not started" for a release whose rollout has not begun', () => {
    render(<ReleaseTiming timing={timed(null, 'proposed')} />);
    expect(screen.getByText('Timing: not started')).toBeTruthy();
    expect(screen.queryByText('Timing not recorded')).toBeNull();
  });

  it('says the sync failed, without claiming the rollout never started', () => {
    const { container, rerender } = render(<ReleaseTiming timing={timed(null, 'sync-failed')} />);
    expect(screen.getByText('Timing not known: sync failed')).toBeTruthy();
    expect(container.innerHTML).not.toMatch(/not started/);
    // One that did start keeps its times: Argo CD retries, so it is still running.
    rerender(<ReleaseTiming timing={timed(running, 'sync-failed')} />);
    expect(screen.getByText('Total running')).toBeTruthy();
  });

  it('is blue only while running, and neutral once finished', () => {
    const { container, rerender } = render(<ReleaseTiming timing={timed(running, 'progressing')} />);
    expect(tones(container)).toEqual(['info', 'info', 'neutral']);
    rerender(<ReleaseTiming timing={timed({ ...full, completionStatus: 'FastPromoted' }, 'healthy')} />);
    expect(tones(container)).toEqual(['neutral', 'neutral', 'neutral', 'ok']);
  });

  it('says a failed read failed, and marks an old answer', () => {
    const { container, rerender } = render(<ReleaseTimingNote timings={{ entries: [], updatedAt: Date.now() }} />);
    expect(container.textContent).toBe('');
    rerender(<ReleaseTimingNote timings={{ error: 'HTTP 502' }} />);
    expect(screen.getByText("Couldn't load release timing: HTTP 502")).toBeTruthy();
    rerender(<ReleaseTimingNote timings={{ entries: [], updatedAt: Date.now() - 5 * 60_000, error: 'HTTP 502' }} />);
    expect(screen.getByText('Release timing is stale, last read 5m ago: HTTP 502')).toBeTruthy();
  });

  it('formats and parses defensively', () => {
    expect(formatSeconds(45)).toBe('45s');
    expect(formatSeconds(3900)).toBe('1h 5m');
    expect(parseReleaseDuration(null)).toBeNull();
    expect(parseReleaseDuration({ startedAt: 'x', manualPauseSeconds: 'a' })).toEqual({
      startedAt: 'x',
      finishedAt: null,
      manualPauseSeconds: null,
      completionStatus: null,
    });
  });
});

describe('timing per environment', () => {
  const prUrl = (prCreatedAt: string) => `https://github.com/o/gitops-bags/pull/${prCreatedAt.slice(8, 10)}`;
  const record = (env: string, duration: unknown, prCreatedAt = '2026-12-01T09:00:00Z', state = 'healthy', tag = '1.1.1-e9080a0') => ({
    name: `release-tracking-${env}-${prCreatedAt}`,
    data: { image: `ghcr.io/o/bags:${tag}@sha256:abc`, env, cluster: 'c1', prCreatedAt, state, prUrl: prUrl(prCreatedAt) },
    duration,
  });

  it('takes the newest record of the image in that environment and cluster', () => {
    const timings = parseReleaseTimings({
      releases: [
        record('dev', full),
        record('prod', full, '2026-12-01T09:00:00Z'),
        record('prod', { ...full, completionStatus: 'Aborted' }, '2026-12-02T09:00:00Z'),
        record('qa', null),
      ],
    });
    const tag = '1.1.1-e9080a0';
    expect(timingFor(timings, tag, 'dev', 'c1')).toMatchObject({ state: 'healthy', duration: full });
    expect(timingFor(timings, tag, 'prod', 'c1')?.duration?.completionStatus).toBe('Aborted');
    expect(timingFor(timings, tag, 'qa', 'c1')).toMatchObject({ state: 'healthy', duration: null });
    // Read, but no record there: not recorded. Not read at all: nothing to show.
    expect(timingFor(timings, tag, 'dev', 'other')).toBeNull();
    expect(timingFor(undefined, tag, 'dev', 'c1')).toBeUndefined();
    expect(parseReleaseTimings({ error: 'x' })).toBeUndefined();
  });

  it('does not let a newer record that never ran hide the earlier run', () => {
    const tag = '1.1.1-e9080a0';
    const newer = '2026-12-03T09:00:00Z';
    for (const state of ['proposed', 'merged', 'closed']) {
      const reissued = parseReleaseTimings({ releases: [record('prod', full), record('prod', null, newer, state)] });
      expect(timingFor(reissued, tag, 'prod', 'c1')).toMatchObject({ state: 'healthy', duration: full });
      const onlyNew = parseReleaseTimings({ releases: [record('prod', null, newer, state)] });
      expect(releaseTiming(timingFor(onlyNew, tag, 'prod', 'c1')).notStarted).toBe(true);
      // The earlier run was before 1.11: it ran, so its timing is not recorded rather than not started.
      const unrecorded = parseReleaseTimings({ releases: [record('prod', null), record('prod', null, newer, state)] });
      expect(releaseTiming(timingFor(unrecorded, tag, 'prod', 'c1')).notStarted).toBe(false);
    }
  });

  it('shows a rollback in flight as not started, not as the earlier run of the same image (A, B, back to A)', () => {
    const a = '1.1.1-e9080a0';
    const history = [
      record('prod', full, '2026-12-01T09:00:00Z', 'superseded', a),
      record('prod', full, '2026-12-02T09:00:00Z', 'healthy', '1.1.2-bbb'),
    ];
    const proposed = parseReleaseTimings({ releases: [...history, record('prod', null, '2026-12-03T09:00:00Z', 'proposed', a)] });
    expect(releaseTiming(timingFor(proposed, a, 'prod', 'c1', { prUrl: prUrl('2026-12-03T09:00:00Z') }))).toMatchObject({ recorded: false, notStarted: true });
    // The record row still says how long the image took when it ran.
    expect(releaseTiming(timingFor(proposed, a, 'prod', 'c1')).totalSeconds).toBe(723);
    const started = parseReleaseTimings({ releases: [...history, record('prod', running, '2026-12-03T09:00:00Z', 'progressing', a)] });
    expect(releaseTiming(timingFor(started, a, 'prod', 'c1', { prUrl: prUrl('2026-12-03T09:00:00Z') })).inProgress).toBe(true);
  });

  it('shows nothing for a delivery in flight whose record is not read yet, not the earlier run of the same image', () => {
    const entries = parseReleaseTimings({ releases: [record('prod', full, '2026-12-01T09:00:00Z', 'superseded')] });
    const tag = '1.1.1-e9080a0';
    expect(timingFor(entries, tag, 'prod', 'c1', { prUrl: prUrl('2026-12-03T09:00:00Z') })).toBeUndefined();
    expect(timingFor(entries, tag, 'prod', 'c1', { prUrl: prUrl('2026-12-01T09:00:00Z').toUpperCase() })?.duration).toEqual(full);
    // A direct commit has no pull request and no record: the earlier run is not its own either.
    expect(timingFor(entries, tag, 'prod', 'c1', {})).toBeUndefined();
    const noUrl = entries!.map(e => ({ ...e, prUrl: undefined }));
    expect(timingFor(noUrl, tag, 'prod', 'c1', {})).toBeUndefined();
  });

  it('takes the run that started last, not the one whose PR is newer', () => {
    const entries = parseReleaseTimings({
      releases: [
        record('prod', { ...running, startedAt: '2026-12-03T12:00:00Z' }, '2026-12-01T09:00:00Z', 'progressing'),
        record('prod', { ...running, startedAt: '2026-12-03T11:00:00Z' }, '2026-12-02T09:00:00Z', 'sync-failed'),
      ],
    });
    const timing = timingFor(entries, '1.1.1-e9080a0', 'prod', 'c1');
    expect(timing?.duration?.startedAt).toBe('2026-12-03T12:00:00Z');
    expect(releaseTiming(timing)).toMatchObject({ inProgress: true, endedAs: undefined });
  });

  it('says "not recorded" for a last run without a time, not the time of an older run', () => {
    const entries = parseReleaseTimings({
      releases: [record('prod', full, '2026-12-01T09:00:00Z', 'superseded'), record('prod', null, '2026-12-02T09:00:00Z', 'progressing')],
    });
    expect(releaseTiming(timingFor(entries, '1.1.1-e9080a0', 'prod', 'c1'))).toMatchObject({ recorded: false, notStarted: false });
  });

  it('takes a sync-failed release as over once a newer one of any image started there', () => {
    const a = '1.1.1-e9080a0';
    const stuck = record('prod', running, '2026-12-01T09:00:00Z', 'sync-failed', a);
    const view = (...newer: unknown[]) =>
      releaseTiming(timingFor(parseReleaseTimings({ releases: [stuck, ...newer] }), a, 'prod', 'c1'));
    expect(view().inProgress).toBe(true);
    const later = { ...running, startedAt: '2099-01-01T00:00:00Z' };
    // Same start: rolled back in mid-rollout, which keeps the rollout's start time.
    expect(view(record('prod', running, '2026-12-02T09:00:00Z', 'progressing', '1.1.2-bbb'))).toMatchObject({ inProgress: false, endedAs: 'replaced' });
    expect(view(record('prod', later, '2026-12-02T09:00:00Z', 'progressing', '1.1.2-bbb'))).toMatchObject({ inProgress: false, endedAs: 'replaced' });
    // Started, though its controller reports no duration.
    expect(view(record('prod', null, '2026-12-02T09:00:00Z', 'healthy', '1.1.2-bbb')).inProgress).toBe(false);
    // Not replaced by one that has not started, is older, or went somewhere else.
    expect(view(record('prod', null, '2026-12-02T09:00:00Z', 'merged', '1.1.2-bbb')).inProgress).toBe(true);
    expect(view(record('prod', full, '2026-11-30T09:00:00Z', 'healthy', '1.1.0-aaa')).inProgress).toBe(true);
    expect(view(record('qa', full, '2026-12-02T09:00:00Z', 'healthy', '1.1.2-bbb')).inProgress).toBe(true);
    const elsewhere = record('prod', full, '2026-12-02T09:00:00Z', 'healthy', '1.1.2-bbb');
    expect(view({ ...elsewhere, data: { ...elsewhere.data, cluster: 'c2' } }).inProgress).toBe(true);
  });

  it('does not call a release replaced when its older PR merged after a newer one', () => {
    const x = '1.1.1-e9080a0';
    const y = '1.1.2-bbb';
    const entries = parseReleaseTimings({
      releases: [
        record('prod', { ...running, startedAt: '2026-12-01T11:00:00Z' }, '2026-12-01T09:00:00Z', 'progressing', x),
        record('prod', { ...running, startedAt: '2026-12-01T10:05:00Z' }, '2026-12-01T10:00:00Z', 'sync-failed', y),
      ],
    });
    expect(releaseTiming(timingFor(entries, x, 'prod', 'c1'))).toMatchObject({ inProgress: true, endedAs: undefined });
    expect(releaseTiming(timingFor(entries, y, 'prod', 'c1'))).toMatchObject({ inProgress: false, endedAs: 'replaced' });
  });

  it('times the furthest Flight environment the release reached', () => {
    const deployments = [{ env: 'dev' }, { env: 'prod-eu' }, { env: 'prod-us' }];
    expect(furthestDeployment(deployments, ['prod-us', 'prod-eu'])?.env).toBe('prod-eu');
    expect(furthestDeployment(deployments)?.env).toBe('prod-us');
    expect(furthestDeployment([])).toBeUndefined();
  });

  it('shows the timing on the release record row', () => {
    const row = {
      id: 'bags@1.1.1-e9080a0',
      imageTag: '1.1.1-e9080a0',
      version: '1.1.1',
      createdAt: '2026-12-01T00:00:00Z',
      current: false,
      status: 'superseded',
      pullRequests: [],
      changeCategories: { features: 0, fixes: 0, chores: 0 },
      commits: [],
      pipelineRuns: [],
      testResults: [],
      securityScans: [],
      hasSbom: false,
      promotionChain: [],
      incidents: [],
      deployments: [{ env: 'prod', cluster: 'c1' }],
      confidence: 55,
    } as unknown as ReleaseRecord;
    const timings = parseReleaseTimings({ releases: [record('prod', full)] });
    const { rerender } = render(<ReleaseRecordList records={[row]} totalKnown={1} onOpen={jest.fn()} timings={timings} />);
    expect(screen.getByText('Total 12m 3s')).toBeTruthy();
    // A cloud target has no Rollout to time.
    const cloudRow = { ...row, deployments: row.deployments.map(d => ({ ...d, cloud: true })) };
    rerender(<ReleaseRecordList records={[cloudRow]} totalKnown={1} onOpen={jest.fn()} timings={timings} />);
    expect(screen.queryByText(/^Total/)).toBeNull();
  });
});

describe('fleet rollout duration rows', () => {
  it('builds one row per status and drops NaN, so no samples is an empty list', () => {
    expect(rolloutDurationQueries(30).p95).toContain('histogram_quantile(0.95');
    expect(buildRolloutDurationRows([], [])).toEqual([]);
    expect(
      buildRolloutDurationRows(
        [{ metric: { status: 'Promoted' }, value: 60 }, { metric: { status: 'Aborted' }, value: NaN }],
        [{ metric: { status: 'Promoted' }, value: 300 }],
      ),
    ).toEqual([{ status: 'Promoted', p50Seconds: 60, p95Seconds: 300 }]);
  });
});
