import { fetchLiveRuns, streamLiveRuns } from './liveRuns.esm.js';

const POLL_MS = 6e3;
const STREAM_FLUSH_MS = 250;
const STREAM_RECONNECT_MS = 2e3;
const STREAM_SHORT_MS = 3e4;
const STREAM_MAX_SHORT = 3;
const STREAM_RETRY_POLLS = 10;
const defaultReads = { stream: streamLiveRuns, poll: fetchLiveRuns };
const registry = /* @__PURE__ */ new WeakMap();
function liveRunsSource(apis, app, reads = defaultReads) {
  let byApp = registry.get(apis.fetchApi);
  if (!byApp) {
    byApp = /* @__PURE__ */ new Map();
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
function createSource(apis, app, reads, onClosed) {
  const listeners = /* @__PURE__ */ new Set();
  let current = { loading: true, loaded: false, pipelineRuns: [], taskRuns: [] };
  let generation;
  function emit(next) {
    current = next;
    listeners.forEach((listener) => listener(current));
  }
  function publish(pipelineRuns, taskRuns) {
    emit({ loading: false, loaded: true, pipelineRuns, taskRuns });
  }
  function open(mode = "stream") {
    const gen = { abort: new AbortController(), polling: false };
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
    const pipelineRuns = /* @__PURE__ */ new Map();
    const taskRuns = /* @__PURE__ */ new Map();
    function flushSoon() {
      if (gen.flushTimer) return;
      gen.flushTimer = setTimeout(() => {
        gen.flushTimer = void 0;
        if (live()) publish([...pipelineRuns.values()], [...taskRuns.values()]);
      }, STREAM_FLUSH_MS);
    }
    async function stream() {
      let openedAt;
      try {
        await reads.stream(
          apis,
          app,
          {
            onSnapshot: (snap) => {
              if (!live()) return;
              openedAt = Date.now();
              pipelineRuns.clear();
              taskRuns.clear();
              for (const pr of snap.pipelineRuns) pipelineRuns.set(pr.metadata.name, pr);
              for (const tr of snap.taskRuns) taskRuns.set(tr.metadata.name, tr);
              publish(snap.pipelineRuns, snap.taskRuns);
            },
            onChange: (c) => {
              if (!live()) return;
              const map = c.kind === "TaskRun" ? taskRuns : pipelineRuns;
              if (c.type === "delete") map.delete(c.name);
              else if (c.object) map.set(c.name, c.object);
              flushSoon();
            }
          },
          gen.abort.signal
        );
      } catch {
      }
      if (!live()) return;
      if (gen.flushTimer) {
        clearTimeout(gen.flushTimer);
        gen.flushTimer = void 0;
        publish([...pipelineRuns.values()], [...taskRuns.values()]);
      }
      if (openedAt === void 0) {
        poll();
        return;
      }
      shortLived = Date.now() - openedAt < STREAM_SHORT_MS ? shortLived + 1 : 0;
      if (shortLived >= STREAM_MAX_SHORT) poll();
      else gen.timer = setTimeout(stream, STREAM_RECONNECT_MS);
    }
    if (mode === "poll") poll();
    else stream();
  }
  function close() {
    const gen = generation;
    generation = void 0;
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
      const mode = generation.polling ? "poll" : "stream";
      close();
      emit({ ...current, loading: current.pipelineRuns.length === 0, error: void 0 });
      open(mode);
    }
  };
}

export { liveRunsSource };
//# sourceMappingURL=liveRunsSource.esm.js.map
