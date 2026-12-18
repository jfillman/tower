import type { LiveStreamHandlers } from './liveRuns';
import { liveRunsSource, type LiveRunsApis, type LiveRunsReads, type LiveRunsSnapshot } from './liveRunsSource';

const pr = (name: string) => ({ metadata: { name, namespace: 'app-a-cicd' } }) as any;

function apis(): LiveRunsApis {
  return { discoveryApi: { getBaseUrl: async () => 'http://be/api/glidepath' }, fetchApi: { fetch: jest.fn() as any } };
}

/** A stream that stays open until aborted, and hands its handlers to the test. */
function openStreams() {
  const opened: { handlers: LiveStreamHandlers; signal: AbortSignal; end: () => void }[] = [];
  const stream = jest.fn(
    (_a: LiveRunsApis, _app: string, handlers: LiveStreamHandlers, signal: AbortSignal) =>
      new Promise<void>(resolve => {
        opened.push({ handlers, signal, end: resolve });
        signal.addEventListener('abort', () => resolve());
      }),
  );
  return { opened, stream };
}

const flush = () => new Promise(resolve => jest.requireActual<typeof globalThis>('timers').setImmediate(resolve));

afterEach(() => jest.useRealTimers());

describe('liveRunsSource', () => {
  it('opens one stream per app however many callers subscribe, and every caller sees its snapshot', async () => {
    const { opened, stream } = openStreams();
    const reads: LiveRunsReads = { stream, poll: jest.fn() };
    const a = apis();
    const seenA: LiveRunsSnapshot[] = [];
    const seenB: LiveRunsSnapshot[] = [];
    const seenC: LiveRunsSnapshot[] = [];
    liveRunsSource(a, 'app-a', reads).subscribe(s => seenA.push(s));
    liveRunsSource(a, 'app-a', reads).subscribe(s => seenB.push(s));
    liveRunsSource(a, 'app-a', reads).subscribe(s => seenC.push(s));
    await flush();
    expect(stream).toHaveBeenCalledTimes(1);

    opened[0].handlers.onSnapshot({ pipelineRuns: [pr('p1')], taskRuns: [] });
    for (const seen of [seenA, seenB, seenC]) {
      expect(seen.at(-1)).toMatchObject({ loading: false, loaded: true, pipelineRuns: [pr('p1')] });
    }
    // Another app gets its own stream.
    liveRunsSource(a, 'app-b', reads).subscribe(() => {});
    await flush();
    expect(stream).toHaveBeenCalledTimes(2);
  });

  it('keeps the stream while any caller remains, closes it when the last one leaves, and opens a fresh one after', async () => {
    const { opened, stream } = openStreams();
    const reads: LiveRunsReads = { stream, poll: jest.fn() };
    const a = apis();
    const leaveFirst = liveRunsSource(a, 'app-a', reads).subscribe(() => {});
    const leaveSecond = liveRunsSource(a, 'app-a', reads).subscribe(() => {});
    await flush();
    leaveFirst();
    expect(opened[0].signal.aborted).toBe(false);
    leaveSecond();
    expect(opened[0].signal.aborted).toBe(true);

    liveRunsSource(a, 'app-a', reads).subscribe(() => {});
    await flush();
    expect(stream).toHaveBeenCalledTimes(2);
    expect(opened[1].signal.aborted).toBe(false);
  });

  it('falls back to polling when the stream cannot be opened, and stops polling when the last caller leaves', async () => {
    jest.useFakeTimers();
    const stream = jest.fn(async () => {
      throw new Error('503');
    });
    const poll = jest.fn(async () => ({ pipelineRuns: [pr('p1')], taskRuns: [] }));
    const seen: LiveRunsSnapshot[] = [];
    const leave = liveRunsSource(apis(), 'app-a', { stream, poll }).subscribe(s => seen.push(s));
    await jest.advanceTimersByTimeAsync(0);
    expect(poll).toHaveBeenCalledTimes(1);
    expect(seen.at(-1)).toMatchObject({ loading: false, pipelineRuns: [pr('p1')] });
    await jest.advanceTimersByTimeAsync(6000);
    expect(poll).toHaveBeenCalledTimes(2);
    leave();
    await jest.advanceTimersByTimeAsync(30_000);
    expect(poll).toHaveBeenCalledTimes(2);
    expect(stream).toHaveBeenCalledTimes(1);
  });

  it('keeps the last runs and reports the error when a poll fails', async () => {
    jest.useFakeTimers();
    const stream = jest.fn(async () => {
      throw new Error('503');
    });
    const poll = jest
      .fn()
      .mockResolvedValueOnce({ pipelineRuns: [pr('p1')], taskRuns: [] })
      .mockRejectedValueOnce(new Error('down'));
    const seen: LiveRunsSnapshot[] = [];
    liveRunsSource(apis(), 'app-a', { stream, poll }).subscribe(s => seen.push(s));
    await jest.advanceTimersByTimeAsync(6000);
    expect(seen.at(-1)).toMatchObject({ loading: false, error: 'Error: down', pipelineRuns: [pr('p1')] });
  });

  it('reopens a stream that ended, and polls after three short-lived streams in a row', async () => {
    jest.useFakeTimers();
    const { opened, stream } = openStreams();
    const poll = jest.fn(async () => ({ pipelineRuns: [], taskRuns: [] }));
    liveRunsSource(apis(), 'app-a', { stream, poll }).subscribe(() => {});
    for (let i = 0; i < 3; i += 1) {
      await jest.advanceTimersByTimeAsync(0);
      opened[i].handlers.onSnapshot({ pipelineRuns: [], taskRuns: [] });
      opened[i].end();
      await jest.advanceTimersByTimeAsync(2000);
    }
    expect(stream).toHaveBeenCalledTimes(3);
    expect(poll).toHaveBeenCalledTimes(1);
  });

  it('batches stream changes for every caller, and restart() reopens the stream for a fresh snapshot', async () => {
    jest.useFakeTimers();
    const { opened, stream } = openStreams();
    const seen: LiveRunsSnapshot[] = [];
    const source = liveRunsSource(apis(), 'app-a', { stream, poll: jest.fn() });
    source.subscribe(s => seen.push(s));
    await jest.advanceTimersByTimeAsync(0);
    opened[0].handlers.onSnapshot({ pipelineRuns: [pr('p1')], taskRuns: [] });
    opened[0].handlers.onChange({ type: 'upsert', kind: 'PipelineRun', name: 'p2', object: pr('p2') });
    opened[0].handlers.onChange({ type: 'delete', kind: 'PipelineRun', name: 'p1' });
    const before = seen.length;
    await jest.advanceTimersByTimeAsync(250);
    expect(seen.length).toBe(before + 1);
    expect(seen.at(-1)?.pipelineRuns).toEqual([pr('p2')]);

    source.restart();
    expect(opened[0].signal.aborted).toBe(true);
    await jest.advanceTimersByTimeAsync(0);
    expect(stream).toHaveBeenCalledTimes(2);
    expect(seen.at(-1)).toMatchObject({ loading: false, pipelineRuns: [pr('p2')] });
  });

  it('restart() on a source that fell back to polling polls at once, without trying the stream again', async () => {
    jest.useFakeTimers();
    const stream = jest.fn(async () => {
      throw new Error('503');
    });
    const poll = jest.fn(async () => ({ pipelineRuns: [], taskRuns: [] }));
    const source = liveRunsSource(apis(), 'app-a', { stream, poll });
    source.subscribe(() => {});
    await jest.advanceTimersByTimeAsync(0);
    expect(poll).toHaveBeenCalledTimes(1);
    source.restart();
    await jest.advanceTimersByTimeAsync(0);
    expect(poll).toHaveBeenCalledTimes(2);
    expect(stream).toHaveBeenCalledTimes(1);
  });

  it('publishes a pending batch before falling back to polling, so a newer poll result is not overwritten', async () => {
    jest.useFakeTimers();
    const { opened, stream } = openStreams();
    const poll = jest.fn(async () => ({ pipelineRuns: [pr('from-poll')], taskRuns: [] }));
    const seen: LiveRunsSnapshot[] = [];
    liveRunsSource(apis(), 'app-a', { stream, poll }).subscribe(s => seen.push(s));
    for (let i = 0; i < 3; i += 1) {
      await jest.advanceTimersByTimeAsync(0);
      opened[i].handlers.onSnapshot({ pipelineRuns: [], taskRuns: [] });
      if (i < 2) {
        opened[i].end();
        await jest.advanceTimersByTimeAsync(2000);
      }
    }
    // The third short stream leaves a change waiting for its batch, then ends: the source falls back to polling.
    opened[2].handlers.onChange({ type: 'upsert', kind: 'PipelineRun', name: 'from-stream', object: pr('from-stream') });
    opened[2].end();
    await jest.advanceTimersByTimeAsync(0);
    expect(poll).toHaveBeenCalledTimes(1);
    expect(seen.some(s => s.pipelineRuns.some(r => r.metadata.name === 'from-stream'))).toBe(true);
    await jest.advanceTimersByTimeAsync(300);
    expect(seen.at(-1)?.pipelineRuns).toEqual([pr('from-poll')]);
  });

  it('tries the stream again after ten polls, and goes back to polling if it again ends early', async () => {
    jest.useFakeTimers();
    let attempts = 0;
    const { opened, stream: openStream } = openStreams();
    const stream = jest.fn((...args: Parameters<LiveRunsReads['stream']>) => {
      attempts += 1;
      return attempts === 1 ? Promise.reject(new Error('busy')) : openStream(...args);
    });
    const poll = jest.fn(async () => ({ pipelineRuns: [], taskRuns: [] }));
    liveRunsSource(apis(), 'app-a', { stream, poll }).subscribe(() => {});
    await jest.advanceTimersByTimeAsync(0);
    expect(poll).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(9 * 6000);
    expect(poll).toHaveBeenCalledTimes(10);
    expect(stream).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(6000);
    expect(stream).toHaveBeenCalledTimes(2);
    expect(poll).toHaveBeenCalledTimes(10);
    // The retried stream answers, then ends at once: straight back to polling, no burst of reconnects.
    opened[0].handlers.onSnapshot({ pipelineRuns: [], taskRuns: [] });
    opened[0].end();
    await jest.advanceTimersByTimeAsync(0);
    expect(poll).toHaveBeenCalledTimes(11);
    expect(stream).toHaveBeenCalledTimes(2);
  });

  it('gives a caller that joins after the snapshot the current runs at once, without a new read', async () => {
    const { opened, stream } = openStreams();
    const a = apis();
    liveRunsSource(a, 'app-a', { stream, poll: jest.fn() }).subscribe(() => {});
    await flush();
    opened[0].handlers.onSnapshot({ pipelineRuns: [pr('p1')], taskRuns: [] });
    const late = liveRunsSource(a, 'app-a', { stream, poll: jest.fn() });
    late.subscribe(() => {});
    expect(late.snapshot()).toMatchObject({ loading: false, pipelineRuns: [pr('p1')] });
    expect(stream).toHaveBeenCalledTimes(1);
  });
});
