import { fetchLiveRuns, streamLiveRuns, type LiveStreamHandlers } from './liveRuns';
import type { RawPipelineRun, RawTaskRun } from './useTektonPipelineRuns';

// One live view of an app's runs, shared by every caller on the page (2026-12-17).
//
// useTektonPipelineRuns is called by the page shell (the tab bar's activity dots), by useReleaseContext and by several
// tabs directly. Each call used to open its own glidepath-api live stream, so one service page held two or three
// streams of the same app at once. A stream holds an HTTP connection for as long as it is open, and a browser talking
// HTTP/1.1 allows six per host: with a few slow reads on top, a newly opened tab's requests waited in the browser and
// never left until a page refresh. Now the first caller for an app opens the stream (or the poll fallback), later
// callers subscribe to the same one, and the last one to leave closes it.

const POLL_MS = 6000;
// The stream's changes come one object at a time, and a run moving emits several at once: subscribers hear about them
// once per this long.
const STREAM_FLUSH_MS = 250;
// A stream that ended (the server closed it, a lagging viewer, a replica restart) is reopened after this long, for a
// fresh snapshot; one that keeps ending within STREAM_SHORT_MS of opening, STREAM_MAX_SHORT times running, gives way
// to polling (see STREAM_RETRY_POLLS).
const STREAM_RECONNECT_MS = 2000;
const STREAM_SHORT_MS = 30_000;
const STREAM_MAX_SHORT = 3;
// A source that fell back to polling tries the stream again after this many polls (about a minute). The source lives as
// long as the page, and the fallback is often tripped by a passing cause (connections busy while the page loads), so
// polling must not become permanent. A retried stream that again ends early goes straight back to polling.
const STREAM_RETRY_POLLS = 10;

export type LiveRunsApis = {
  discoveryApi: { getBaseUrl(id: string): Promise<string> };
  fetchApi: { fetch: typeof fetch };
};

/** What every subscriber sees. A new object on every change, so it can key a memo. */
export interface LiveRunsSnapshot {
  loading: boolean;
  /** Set once a read has answered: the stream's snapshot or a poll. */
  loaded: boolean;
  error?: string;
  pipelineRuns: RawPipelineRun[];
  taskRuns: RawTaskRun[];
}

export interface LiveRunsSource {
  snapshot(): LiveRunsSnapshot;
  subscribe(listener: (s: LiveRunsSnapshot) => void): () => void;
  /** A fresh read now: the stream is reopened (a new snapshot) or, when polling, polled at once. */
  restart(): void;
}

/** The reads the source makes; tests pass fakes. */
export interface LiveRunsReads {
  stream(apis: LiveRunsApis, app: string, handlers: LiveStreamHandlers, signal: AbortSignal): Promise<void>;
  poll(apis: LiveRunsApis, app: string): Promise<{ pipelineRuns: RawPipelineRun[]; taskRuns: RawTaskRun[] }>;
}

const defaultReads: LiveRunsReads = { stream: streamLiveRuns, poll: fetchLiveRuns };

// Keyed by the page's fetchApi (one per app instance), then by app name.
const registry = new WeakMap<object, Map<string, LiveRunsSource>>();

/** The shared source for this app: created on first use, closed and forgotten when its last subscriber leaves. */
export function liveRunsSource(apis: LiveRunsApis, app: string, reads: LiveRunsReads = defaultReads): LiveRunsSource {
  let byApp = registry.get(apis.fetchApi);
  if (!byApp) {
    byApp = new Map();
    registry.set(apis.fetchApi, byApp);
  }
  const existing = byApp.get(app);
  if (existing) return existing;
  const created = createSource(apis, app, reads, () => {
    if (byApp?.get(app) === created) byApp.delete(app);
  });
  byApp.set(app, created);
  return created;
}

function createSource(apis: LiveRunsApis, app: string, reads: LiveRunsReads, onClosed: () => void): LiveRunsSource {
  const listeners = new Set<(s: LiveRunsSnapshot) => void>();
  let current: LiveRunsSnapshot = { loading: true, loaded: false, pipelineRuns: [], taskRuns: [] };
  // One generation per open of the reads; a restart or close ends it, and anything it still does is ignored.
  let generation: { abort: AbortController; timer?: ReturnType<typeof setTimeout>; flushTimer?: ReturnType<typeof setTimeout>; polling: boolean } | undefined;

  function emit(next: LiveRunsSnapshot) {
    current = next;
    listeners.forEach(listener => listener(current));
  }

  function publish(pipelineRuns: RawPipelineRun[], taskRuns: RawTaskRun[]) {
    emit({ loading: false, loaded: true, pipelineRuns, taskRuns });
  }

  function open(mode: 'stream' | 'poll' = 'stream') {
    const gen = { abort: new AbortController(), polling: false } as NonNullable<typeof generation>;
    generation = gen;
    const live = () => generation === gen;

    let pollsSinceStream = 0;
    let shortLived = 0;
    async function poll() {
      gen.polling = true;
      pollsSinceStream += 1;
      try {
        const result = await reads.poll(apis, app);
        if (!live()) return;
        publish(result.pipelineRuns, result.taskRuns);
      } catch (e) {
        if (live()) emit({ ...current, loading: false, error: String(e) });
      }
      if (!live()) return;
      if (pollsSinceStream >= STREAM_RETRY_POLLS) {
        pollsSinceStream = 0;
        gen.polling = false;
        shortLived = STREAM_MAX_SHORT - 1;
        gen.timer = setTimeout(stream, POLL_MS);
      } else {
        gen.timer = setTimeout(poll, POLL_MS);
      }
    }

    const pipelineRuns = new Map<string, RawPipelineRun>();
    const taskRuns = new Map<string, RawTaskRun>();
    function flushSoon() {
      if (gen.flushTimer) return;
      gen.flushTimer = setTimeout(() => {
        gen.flushTimer = undefined;
        if (live()) publish([...pipelineRuns.values()], [...taskRuns.values()]);
      }, STREAM_FLUSH_MS);
    }
    async function stream() {
      let openedAt: number | undefined;
      try {
        await reads.stream(
          apis,
          app,
          {
            onSnapshot: snap => {
              if (!live()) return;
              openedAt = Date.now();
              pipelineRuns.clear();
              taskRuns.clear();
              for (const pr of snap.pipelineRuns) pipelineRuns.set(pr.metadata.name, pr);
              for (const tr of snap.taskRuns) taskRuns.set(tr.metadata.name, tr);
              publish(snap.pipelineRuns, snap.taskRuns);
            },
            onChange: c => {
              if (!live()) return;
              const map: Map<string, any> = c.kind === 'TaskRun' ? taskRuns : pipelineRuns;
              if (c.type === 'delete') map.delete(c.name);
              else if (c.object) map.set(c.name, c.object);
              flushSoon();
            },
          },
          gen.abort.signal,
        );
      } catch {
        // Not opened (an older backend, a full replica, an error): poll, as before. Opened and then broken: reopen.
      }
      if (!live()) return;
      // Changes still waiting for their batch are published now, so a poll that answers sooner is never
      // overwritten by the older stream state when the batch timer fires.
      if (gen.flushTimer) {
        clearTimeout(gen.flushTimer);
        gen.flushTimer = undefined;
        publish([...pipelineRuns.values()], [...taskRuns.values()]);
      }
      if (openedAt === undefined) {
        poll();
        return;
      }
      shortLived = Date.now() - openedAt < STREAM_SHORT_MS ? shortLived + 1 : 0;
      if (shortLived >= STREAM_MAX_SHORT) poll();
      else gen.timer = setTimeout(stream, STREAM_RECONNECT_MS);
    }

    if (mode === 'poll') poll();
    else stream();
  }

  function close() {
    const gen = generation;
    generation = undefined;
    if (!gen) return;
    gen.abort.abort();
    if (gen.timer) clearTimeout(gen.timer);
    if (gen.flushTimer) clearTimeout(gen.flushTimer);
  }

  return {
    snapshot: () => current,
    subscribe(listener) {
      listeners.add(listener);
      if (!generation) open();
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          close();
          onClosed();
        }
      };
    },
    restart() {
      if (!generation) return;
      // A source that has fallen back to polling polls at once; a streaming one reopens its stream.
      const mode = generation.polling ? 'poll' : 'stream';
      close();
      emit({ ...current, loading: current.pipelineRuns.length === 0, error: undefined });
      open(mode);
    },
  };
}
