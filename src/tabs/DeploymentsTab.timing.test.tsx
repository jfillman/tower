import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { DeploymentsTab } from './DeploymentsTab';

// Which release record the stage detail times (RO-6). The delivery, the timing pick and StageDetail are the real ones;
// everything that would read a cluster is not.
let mockPrs: unknown[] = [];
let mockEntries: unknown[] = [];
const mockEnv = {
  key: 'c1/prod',
  env: 'prod',
  cluster: 'c1',
  namespace: 'app-bags-prod',
  image: 'ghcr.io/o/bags:1.0.1-bbb',
  argoAppName: 'bags-prod',
  argoSyncStatus: 'Synced',
  argoHealthStatus: 'Healthy',
  argoOperationPhase: 'Succeeded',
  argoOperationStartedAt: '2026-12-04T00:00:00Z',
  argoOperationFinishedAt: '2026-12-04T00:01:00Z',
  argoHealthSince: '2026-12-04T00:02:00Z',
};
const mockEnvironments = [mockEnv];
const mockOrder = { data: ['prod'], upper: ['prod'] };
const mockNone = {};

jest.mock('../useReleaseContext', () => ({
  ...jest.requireActual('../useReleaseContext'),
  useReleaseContext: () => ({
    environments: mockEnvironments,
    loading: false,
    appName: 'bags',
    gitopsPrs: mockPrs,
    pipelineOrder: mockOrder,
    deployHistory: mockNone,
    provenanceByImage: mockNone,
    refresh: () => undefined,
  }),
}));
jest.mock('../useReleaseData', () => ({ ...jest.requireActual('../useReleaseData'), useArgoActions: () => mockNone }));
jest.mock('../tekton/useTektonPipelineRuns', () => ({ useTektonPipelineRuns: () => ({ runs: [], loading: false }) }));
jest.mock('../deployment/useNamespaceEvents', () => ({ useNamespaceEvents: () => undefined }));
jest.mock('../useReleaseDurations', () => ({ useReleaseDurations: () => ({ entries: mockEntries, updatedAt: 1 }) }));
jest.mock('../environments/ClusterNote', () => ({ ClusterNote: () => null }));
jest.mock('./deployments/ArgoCommandPanel', () => ({ ArgoCommandPanel: () => null }));
jest.mock('./deployments/TroubleshootBanner', () => ({ TroubleshootBanner: () => null }));

const pr = (number: number, title: string, at: string, state: 'open' | 'merged') => ({
  repo: 'gitops',
  number,
  title,
  url: `https://github.com/o/gitops-bags/pull/${number}`,
  draft: false,
  labels: [],
  createdAt: at,
  updatedAt: at,
  state,
  mergedAt: state === 'merged' ? at : undefined,
});
const entry = (prNumber: number, imageTag: string, prCreatedAt: string, state: string, finishedAt?: string) => ({
  imageTag,
  env: 'prod',
  cluster: 'c1',
  prCreatedAt,
  prUrl: `https://github.com/o/gitops-bags/pull/${prNumber}`,
  state,
  duration: finishedAt
    ? { startedAt: '2026-12-01T10:00:00Z', finishedAt, manualPauseSeconds: null, completionStatus: 'Promoted' }
    : null,
});
const releaseA = pr(1, 'Release: bags to prod @ 1.0.0-aaa', '2026-12-01T09:00:00Z', 'merged');
const releaseB = pr(2, 'Release: bags to prod @ 1.0.1-bbb', '2026-12-02T09:00:00Z', 'merged');
const ranA = entry(1, '1.0.0-aaa', '2026-12-01T09:00:00Z', 'superseded', '2026-12-01T10:05:00Z');
const ranB = entry(2, '1.0.1-bbb', '2026-12-02T09:00:00Z', 'healthy', '2026-12-01T10:07:00Z');

const renderTab = () => render(<MemoryRouter><DeploymentsTab /></MemoryRouter>);

describe('DeploymentsTab release timing', () => {
  it('says a rollback to an earlier image has not started, instead of showing that image\'s earlier run', () => {
    mockPrs = [releaseA, releaseB, pr(3, 'Rollback: bags prod to 1.0.0-aaa', '2026-12-03T09:00:00Z', 'open')];
    mockEntries = [ranA, ranB, entry(3, '1.0.0-aaa', '2026-12-03T09:00:00Z', 'proposed')];
    renderTab();
    expect(screen.getByText('Timing: not started')).toBeTruthy();
    expect(screen.queryByText('Total 5m')).toBeNull();
  });

  it('shows no timing for a rollback whose own record is not read yet', () => {
    mockPrs = [releaseA, releaseB, pr(3, 'Rollback: bags prod to 1.0.0-aaa', '2026-12-03T09:00:00Z', 'open')];
    mockEntries = [ranA, ranB];
    renderTab();
    expect(screen.queryByText(/^Total/)).toBeNull();
    expect(screen.queryByText(/^Timing/)).toBeNull();
  });

  it('shows the finished run when nothing is in flight, past a newer record that never ran', () => {
    mockPrs = [releaseA, releaseB];
    mockEntries = [ranA, ranB, entry(4, '1.0.1-bbb', '2026-12-03T09:00:00Z', 'closed')];
    renderTab();
    expect(screen.getByText('Total 7m')).toBeTruthy();
    expect(screen.queryByText('Total 5m')).toBeNull();
    expect(screen.queryByText('Timing: not started')).toBeNull();
  });
});
