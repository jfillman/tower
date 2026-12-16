import { createContext, createElement, useCallback, useContext, type ReactNode } from 'react';
import { discoveryApiRef, fetchApiRef, useApi } from '@backstage/core-plugin-api';
import { usePolled, type Polled } from '../fleet/usePolled';

// Agent requests: the questions Hangar agents ask people through Clearance (human.request), the ones the signed-in
// person may answer, from the backstage backend's /api/agent-requests (agentRequests.ts there). Clearance decides who
// may answer (the agent's session owner, or a member of its definition's owner team); this view only lists and
// answers. Polled every 30 s while the page is visible; a notification arrives for each new question too.

/**
 * A question's part in starting the agent's next run (I-121), as the Autopilot gateway sends it. Absent on a question
 * whose answer starts nothing, and from a gateway older than this. State and reason may grow: unknown ones show `message`.
 */
export interface AnswerStart {
  /** The task's original input: another person's text, when the asker is not you. */
  input?: string;
  /** The round an answer starts, and the limit. */
  round: number;
  max_rounds: number;
  /** on_answer, waiting, starting, started, not_started. */
  state: string;
  reason: string | null;
  message: string | null;
  /** The new run's session, once claimed; it is a run to open only when `state` is started. */
  session: string | null;
  run: string | null;
}

/** Nothing more will be decided. */
export const isFinalStart = (s: AnswerStart | null | undefined) => s?.state === 'started' || s?.state === 'not_started';

export interface AgentRequest {
  id: string;
  task_id: string;
  session: string;
  agent: string;
  /** The session's owner, `user:<login>`. */
  owner: string;
  /** The agent definition's owner team, a group ref, if it has one. */
  group: string | null;
  question: string;
  /** When non-empty, the answer must be one of these. */
  options: string[];
  created_at: string;
  expires_at: string;
  status: 'pending' | 'answered' | 'expired' | 'closed';
  answer: string | null;
  answered_by: string | null;
  answered_at?: string | null;
  start?: AnswerStart | null;
}

export const POLL_MS = 30_000;

/** An answer Clearance refused, with its rule and hint (HR-ANSWERED, HR-EXPIRED, HR-ANSWER, ...). */
export class AnswerError extends Error {
  constructor(message: string, readonly status: number, readonly rule?: string, readonly hint?: string) {
    super(message);
  }
}

export type AgentRequestsState = Polled<AgentRequest[]> & {
  answer: (id: string, answer: string) => Promise<AgentRequest>;
  /** One question, answered or not. A backend or gateway without the route answers 404 (an AnswerError). */
  read: (id: string) => Promise<AgentRequest>;
};

/** One poll for the whole Tower page (the header chip, the home link, For you and the page itself share it). */
function usePolledAgentRequests(): AgentRequestsState {
  const discoveryApi = useApi(discoveryApiRef);
  const fetchApi = useApi(fetchApiRef);
  const fetcher = useCallback(async () => {
    const base = await discoveryApi.getBaseUrl('agent-requests');
    const res = await fetchApi.fetch(`${base}/requests`);
    const body = await res.json().catch(() => undefined);
    if (!res.ok) throw new Error(body?.error ?? `agent requests failed with ${res.status}`);
    return (body?.items ?? []) as AgentRequest[];
  }, [discoveryApi, fetchApi]);
  const polled = usePolled('agent-requests', fetcher, POLL_MS);
  const answer = useCallback(
    async (id: string, text: string) => {
      const base = await discoveryApi.getBaseUrl('agent-requests');
      const res = await fetchApi.fetch(`${base}/requests/${encodeURIComponent(id)}/answer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answer: text }),
      });
      const body = await res.json().catch(() => undefined);
      if (!res.ok) throw new AnswerError(body?.error ?? `answer failed with ${res.status}`, res.status, body?.rule, body?.hint);
      return body as AgentRequest;
    },
    [discoveryApi, fetchApi],
  );
  const read = useCallback(
    async (id: string) => {
      const base = await discoveryApi.getBaseUrl('agent-requests');
      const res = await fetchApi.fetch(`${base}/requests/${encodeURIComponent(id)}`);
      const body = await res.json().catch(() => undefined);
      if (!res.ok || !body) throw new AnswerError(body?.error ?? `reading the question failed with ${res.status}`, res.status, body?.rule, body?.hint);
      return body as AgentRequest;
    },
    [discoveryApi, fetchApi],
  );
  return { ...polled, answer, read };
}

const Ctx = createContext<AgentRequestsState | undefined>(undefined);

export function AgentRequestsProvider({ children }: { children: ReactNode }) {
  return createElement(Ctx.Provider, { value: usePolledAgentRequests() }, children);
}

/** The shared agent-requests state. Tower's page renders an AgentRequestsProvider at its root. */
export function useAgentRequests(): AgentRequestsState {
  const shared = useContext(Ctx);
  if (!shared) throw new Error('useAgentRequests needs an AgentRequestsProvider above it');
  return shared;
}

/** `user:jfillman` -> `jfillman`; `group:default/team-platform` -> `team-platform`. */
export const shortRef = (ref: string | null | undefined) => (ref ? ref.replace(/^(user|group):([^/]+\/)?/, '') : '');
