import React, { StrictMode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useTektonPipelineRuns } from './useTektonPipelineRuns';

// One page's callers: the shell's tab bar, the release context and a tab. Before 2026-12-17 each opened its own
// live stream; now they share one per app.

const mockDiscovery = { getBaseUrl: async () => 'http://be/api/glidepath' };
const opened: { url: string; signal: AbortSignal }[] = [];
const snapshot = new TextEncoder().encode(
  'event: snapshot\ndata: {"pipelineRuns":[{"metadata":{"name":"p1","namespace":"app-shop-cicd","creationTimestamp":"2026-12-17T00:00:00Z"}}],"taskRuns":[]}\n\n',
);
const mockFetcher = {
  fetch: jest.fn(async (url: string, init: { signal: AbortSignal }) => {
    opened.push({ url, signal: init.signal });
    let sent = false;
    return {
      ok: true,
      body: {
        getReader: () => ({
          read: () =>
            sent
              ? new Promise(resolve => init.signal.addEventListener('abort', () => resolve({ done: true, value: undefined })))
              : ((sent = true), Promise.resolve({ done: false, value: snapshot })),
        }),
      },
    };
  }),
};

jest.mock('@backstage/core-plugin-api', () => ({
  ...jest.requireActual('@backstage/core-plugin-api'),
  useApi: (ref: { id: string }) => (ref.id === 'core.discovery' ? mockDiscovery : mockFetcher),
}));
jest.mock('../platformConfig', () => ({
  ...jest.requireActual('../platformConfig'),
  usePlatformConfig: () => ({ controlPlaneCluster: 'dev-cluster' }),
}));

function usePage() {
  return {
    shell: useTektonPipelineRuns('shop'),
    releaseContext: useTektonPipelineRuns('shop', 0),
    tab: useTektonPipelineRuns('shop'),
  };
}

it('a page with three callers for one app opens one live stream, and closes it when the page goes', async () => {
  const { result, unmount } = renderHook(() => usePage());
  await waitFor(() => expect(result.current.tab.runs.map(r => r.name)).toEqual(['p1']));
  expect(result.current.shell.runs.map(r => r.name)).toEqual(['p1']);
  expect(result.current.releaseContext.runs.map(r => r.name)).toEqual(['p1']);
  expect(opened.filter(o => o.url.includes('/live-stream'))).toHaveLength(1);
  // Each caller has its own summaries: an in-place edit by one never reaches another.
  expect(result.current.shell.runs[0]).not.toBe(result.current.tab.runs[0]);
  act(() => unmount());
  expect(opened[0].signal.aborted).toBe(true);
});

it('under StrictMode (effects mounted twice) the page still ends up with exactly one open stream', async () => {
  opened.length = 0;
  const { result, unmount } = renderHook(() => usePage(), {
    wrapper: ({ children }: { children: React.ReactNode }) => <StrictMode>{children}</StrictMode>,
  });
  await waitFor(() => expect(result.current.tab.runs.map(r => r.name)).toEqual(['p1']));
  expect(opened.filter(o => !o.signal.aborted)).toHaveLength(1);
  act(() => unmount());
  expect(opened.filter(o => !o.signal.aborted)).toHaveLength(0);
});
