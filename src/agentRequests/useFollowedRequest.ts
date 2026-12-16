import { useCallback, useEffect, useState } from 'react';
import { identityApiRef, useApi } from '@backstage/core-plugin-api';
import { AnswerError, isFinalStart, useAgentRequests, type AgentRequest } from './useAgentRequests';

// Following an answered question until the agent's next run has started or will not (I-121): the backstage backend's
// GET /requests/:id, which asks the Autopilot gateway for the signed-in person.

export const FOLLOW_MS = 10_000;
/** The gateway looks again every minute; another open question or a run still going can take far longer than a page is watched. */
export const FOLLOW_LIMIT_MS = 30 * 60_000;

/**
 * Why nothing is being checked any more, or undefined while it is: `limit` after FOLLOW_LIMIT_MS, `refused` when the
 * backend or gateway says no (a 4xx: a version without the route, or a question that is no longer yours to read).
 */
export type FollowStopped = 'limit' | 'refused';

export interface Followed {
  request: AgentRequest;
  stopped?: FollowStopped;
  /** Follow for another FOLLOW_LIMIT_MS. */
  again: () => void;
}

/** Follows `initial` (a question with `start`) until its start is final, the component unmounts or the limit passes. */
export function useFollowedRequest(initial: AgentRequest): Followed {
  const { read } = useAgentRequests();
  const [request, setRequest] = useState(initial);
  const [stopped, setStopped] = useState<FollowStopped>();
  const [round, setRound] = useState(0);
  const { id } = initial;
  const final = isFinalStart(request.start);

  useEffect(() => {
    if (final) return undefined;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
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
          // Anything but a refusal may pass: keep what is known and try again.
          if (e instanceof AnswerError && e.status >= 400 && e.status < 500 && e.status !== 429) {
            setStopped('refused');
            return;
          }
        }
      }
      if (Date.now() >= until) setStopped('limit');
      else timer = setTimeout(tick, FOLLOW_MS);
    };
    // The first look is at once only when asked for again: `initial` was read a moment ago.
    timer = setTimeout(tick, round > 0 ? 0 : FOLLOW_MS);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [id, read, final, round]);

  const again = useCallback(() => {
    setStopped(undefined);
    setRound(n => n + 1);
  }, []);
  return { request, stopped, again };
}

/** A question read once by id: undefined while reading, null when it cannot be read (then the page says what it always did). */
export function useRequestOnce(id: string | undefined): AgentRequest | null | undefined {
  const { read } = useAgentRequests();
  const [found, setFound] = useState<{ id: string; request: AgentRequest | null }>();
  useEffect(() => {
    if (!id) return undefined;
    let cancelled = false;
    read(id).then(
      request => !cancelled && setFound({ id, request }),
      () => !cancelled && setFound({ id, request: null }),
    );
    return () => {
      cancelled = true;
    };
  }, [id, read]);
  return id && found?.id === id ? found.request : undefined;
}

/** The signed-in person as the gateway names them (`user:<login>`): undefined while reading, null when it cannot be told. */
export function useSignedInPerson(): string | null | undefined {
  const identityApi = useApi(identityApiRef);
  const [person, setPerson] = useState<string | null>();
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
