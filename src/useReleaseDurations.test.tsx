import { act, renderHook } from '@testing-library/react';
import { useReleaseDurations } from './useReleaseDurations';

const mockDiscovery = { getBaseUrl: async () => 'http://be/api/glidepath' };
const mockFetcher = { fetch: jest.fn() };

jest.mock('@backstage/core-plugin-api', () => ({
  ...jest.requireActual('@backstage/core-plugin-api'),
  useApi: (ref: { id: string }) => (ref.id === 'core.discovery' ? mockDiscovery : mockFetcher),
}));

const answer = (tag: string) => ({
  ok: true,
  status: 200,
  json: async () => ({ releases: [{ name: 'r', data: { image: `ghcr.io/o/app:${tag}`, env: 'prod' }, duration: null }] }),
});
const failure = (status: number) => ({ ok: false, status, json: async () => ({ error: 'x' }) });
const urls = () => mockFetcher.fetch.mock.calls.map(([url]) => url as string);
const advance = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });

let hidden = false;

beforeEach(() => {
  jest.useFakeTimers();
  mockFetcher.fetch.mockReset();
  hidden = false;
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
});
afterEach(() => {
  jest.useRealTimers();
  delete (document as unknown as { hidden?: boolean }).hidden;
});

describe('useReleaseDurations', () => {
  it('stops asking a backend without the route, and does not call that a failure', async () => {
    mockFetcher.fetch.mockResolvedValue(failure(404));
    const { result } = renderHook(() => useReleaseDurations('bags'));
    await advance(0);
    await advance(10 * 60_000);
    expect(urls()).toEqual(['http://be/api/glidepath/release-timing?appName=bags']);
    expect(result.current).toEqual({});
  });

  it('reports a failed read, keeps the last answer, and clears the error when a read works again', async () => {
    mockFetcher.fetch.mockResolvedValueOnce(answer('1')).mockResolvedValueOnce(failure(502)).mockResolvedValue(answer('2'));
    const { result } = renderHook(() => useReleaseDurations('bags'));
    await advance(0);
    const { updatedAt } = result.current;
    expect(updatedAt).toBeDefined();
    await advance(60_000);
    expect(result.current.error).toBe('HTTP 502');
    expect(result.current.entries?.[0].imageTag).toBe('1');
    expect(result.current.updatedAt).toBe(updatedAt);
    await advance(60_000);
    expect(result.current.error).toBeUndefined();
    expect(result.current.entries?.[0].imageTag).toBe('2');
  });

  it("drops the old app's timings on a switch, and ignores its late answer", async () => {
    let answerBags: (r: unknown) => void = () => {};
    mockFetcher.fetch.mockImplementation((url: string) =>
      url.endsWith('=bags') ? new Promise(resolve => { answerBags = resolve; }) : Promise.resolve(answer('gate-1')),
    );
    const { result, rerender } = renderHook(({ app }) => useReleaseDurations(app), { initialProps: { app: 'bags' } });
    await advance(0);
    rerender({ app: 'gate' });
    await advance(0);
    expect(result.current.entries?.[0].imageTag).toBe('gate-1');
    answerBags(answer('bags-1'));
    await advance(60_000);
    expect(result.current.entries?.[0].imageTag).toBe('gate-1');
    expect(urls().filter(u => u.endsWith('=bags'))).toHaveLength(1);
  });

  it('stops polling after unmount', async () => {
    mockFetcher.fetch.mockResolvedValue(answer('1'));
    const { unmount } = renderHook(() => useReleaseDurations('bags'));
    await advance(0);
    unmount();
    await advance(5 * 60_000);
    expect(urls()).toHaveLength(1);
  });

  it('fetches nothing while the page is hidden, and goes on when it is shown', async () => {
    mockFetcher.fetch.mockResolvedValue(answer('1'));
    renderHook(() => useReleaseDurations('bags'));
    await advance(0);
    hidden = true;
    await advance(5 * 60_000);
    expect(urls()).toHaveLength(1);
    hidden = false;
    await advance(60_000);
    expect(urls()).toHaveLength(2);
  });
});
