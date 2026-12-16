import { useState, useEffect, useCallback } from 'react';
import { useApi, identityApiRef } from '@backstage/core-plugin-api';
import { useAgentRequests, isFinalStart, AnswerError } from './useAgentRequests.esm.js';

const FOLLOW_MS = 1e4;
const FOLLOW_LIMIT_MS = 30 * 6e4;
function useFollowedRequest(initial) {
  const { read } = useAgentRequests();
  const [request, setRequest] = useState(initial);
  const [stopped, setStopped] = useState();
  const [round, setRound] = useState(0);
  const { id } = initial;
  const final = isFinalStart(request.start);
  useEffect(() => {
    if (final) return void 0;
    let cancelled = false;
    let timer;
    const until = Date.now() + FOLLOW_LIMIT_MS;
    const tick = async () => {
      if (!document.hidden) {
        try {
          const now = await read(id);
          if (cancelled) return;
          if (now.start) setRequest(now);
          if (isFinalStart(now.start)) return;
        } catch (e) {
          if (cancelled) return;
          if (e instanceof AnswerError && e.status >= 400 && e.status < 500 && e.status !== 429) {
            setStopped("refused");
            return;
          }
        }
      }
      if (Date.now() >= until) setStopped("limit");
      else timer = setTimeout(tick, FOLLOW_MS);
    };
    timer = setTimeout(tick, round > 0 ? 0 : FOLLOW_MS);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [id, read, final, round]);
  const again = useCallback(() => {
    setStopped(void 0);
    setRound((n) => n + 1);
  }, []);
  return { request, stopped, again };
}
function useRequestOnce(id) {
  const { read } = useAgentRequests();
  const [found, setFound] = useState();
  useEffect(() => {
    if (!id) return void 0;
    let cancelled = false;
    read(id).then(
      (request) => !cancelled && setFound({ id, request }),
      () => !cancelled && setFound({ id, request: null })
    );
    return () => {
      cancelled = true;
    };
  }, [id, read]);
  return id && found?.id === id ? found.request : void 0;
}
function useSignedInPerson() {
  const identityApi = useApi(identityApiRef);
  const [person, setPerson] = useState();
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { userEntityRef } = await identityApi.getBackstageIdentity();
        const login = /^user:[^/]+\/(.+)$/i.exec(userEntityRef)?.[1];
        if (!cancelled) setPerson(login ? `user:${login}` : null);
      } catch {
        if (!cancelled) setPerson(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [identityApi]);
  return person;
}

export { FOLLOW_LIMIT_MS, FOLLOW_MS, useFollowedRequest, useRequestOnce, useSignedInPerson };
//# sourceMappingURL=useFollowedRequest.esm.js.map
