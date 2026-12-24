import { render, screen } from '@testing-library/react';
import { ReleaseRecordList } from './ReleaseRecordList';
import { ReleaseTiming } from './ReleaseTiming';
import {
  formatSeconds,
  furthestDeployment,
  parseReleaseDuration,
  parseReleaseTimings,
  releaseTiming,
  timingFor,
} from './releaseTiming';
import type { ReleaseRecord } from './useReleaseRecords';
import { buildRolloutDurationRows, rolloutDurationQueries } from './fleet/rolloutDuration';

const full = {
  startedAt: '2026-12-01T10:00:00Z',
  finishedAt: '2026-12-01T10:12:03Z',
  manualPauseSeconds: 123,
  completionStatus: 'Promoted',
};

describe('release timing', () => {
  it('shows total, progressing (total minus manual pause) and waiting for a record with all four fields', () => {
    expect(releaseTiming(full)).toMatchObject({
      recorded: true,
      totalSeconds: 723,
      progressingSeconds: 600,
      waitingSeconds: 123,
      inProgress: false,
      completionStatus: 'Promoted',
    });
    render(<ReleaseTiming duration={full} />);
    expect(screen.getByText('Total 12m 3s')).toBeTruthy();
    expect(screen.getByText('Progressing 10m')).toBeTruthy();
    expect(screen.getByText('Waiting on approval 2m 3s')).toBeTruthy();
    expect(screen.getByText('Promoted')).toBeTruthy();
  });

  it('says "not recorded", never 0s, for a release whose duration is null (before Argo Rollouts 1.11)', () => {
    const { container } = render(<ReleaseTiming duration={null} />);
    expect(screen.getByText('Timing not recorded')).toBeTruthy();
    expect(container.textContent).not.toMatch(/0s/);
    // A duration object with no start is the same: nothing to measure from.
    expect(releaseTiming({ ...full, startedAt: null }).recorded).toBe(false);
  });

  it('shows nothing while the duration is not read yet (undefined)', () => {
    const { container } = render(<ReleaseTiming duration={undefined} />);
    expect(container.textContent).toBe('');
  });

  it('shows an aborted completionStatus as a failed chip', () => {
    render(<ReleaseTiming duration={{ ...full, completionStatus: 'Aborted' }} />);
    const chip = screen.getByText('Aborted');
    expect(chip).toBeTruthy();
    expect(chip.className).toMatch(/bad/);
  });

  it('keeps a reported zero manual pause as 0s, and a rollout still running without a total', () => {
    render(<ReleaseTiming duration={{ ...full, manualPauseSeconds: 0 }} />);
    expect(screen.getByText('Waiting on approval 0s')).toBeTruthy();
    expect(releaseTiming({ ...full, finishedAt: null, completionStatus: null })).toMatchObject({
      recorded: true,
      inProgress: true,
      totalSeconds: undefined,
      progressingSeconds: undefined,
    });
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
  const record = (env: string, duration: unknown, prCreatedAt = '2026-12-01T09:00:00Z') => ({
    name: `release-tracking-${env}-${prCreatedAt}`,
    data: { image: 'ghcr.io/o/bags:1.1.1-e9080a0@sha256:abc', env, cluster: 'c1', prCreatedAt },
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
    expect(timingFor(timings, tag, 'dev', 'c1')).toEqual(full);
    expect(timingFor(timings, tag, 'prod', 'c1')?.completionStatus).toBe('Aborted');
    expect(timingFor(timings, tag, 'qa', 'c1')).toBeNull();
    // Read, but no record there: not recorded. Not read at all: nothing to show.
    expect(timingFor(timings, tag, 'dev', 'other')).toBeNull();
    expect(timingFor(undefined, tag, 'dev', 'c1')).toBeUndefined();
    expect(parseReleaseTimings({ error: 'x' })).toBeUndefined();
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
    render(<ReleaseRecordList records={[row]} totalKnown={1} onOpen={jest.fn()} timings={timings} />);
    expect(screen.getByText('Total 12m 3s')).toBeTruthy();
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
