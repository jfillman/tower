import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { makeStyles } from '@material-ui/core/styles';
import type { Theme } from '@material-ui/core/styles';
import { fontMono, useHangarTokens, type HangarTokens } from '../brand/tokens';
import { formatDateTime, relativeTime, timeUntil } from '../shared/format';
import { Button, Callout, Card, EmptyNote, Hint, PageHeader, TextLink } from '../ui';
import { AfterAnswer, BeforeAnswer } from './AnswerStart';
import { AnswerError, shortRef, useAgentRequests, type AgentRequest } from './useAgentRequests';
import { useAgentRequestStatuses } from './useAgentRequestStatuses';
import { useRequestOnce, useSignedInPerson } from './useFollowedRequest';

// The Agent requests page (?view=agent-requests): each question an agent asked that you may answer, from your own
// session or for one of your teams. Options become one button each; a question without options takes a written
// answer. One answer per question: whoever answers first wins, and Clearance records who it was. A notification links
// to its own question (&id=<id>): that one is scrolled to and outlined, or, when it is no longer open, the page says
// what became of it.
//
// When the answer starts the agent's next run (`start`, I-121) the card says so before the answer, and stays after it,
// off the list as the question then is, to follow the start (AnswerStart.tsx).

const useStyles = makeStyles<Theme, { t: HangarTokens }>(() => ({
  root: { padding: '20px 24px 40px', display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 960 },
  body: { display: 'flex', flexDirection: 'column', gap: 10 },
  meta: { fontFamily: fontMono, fontSize: 11, color: ({ t }) => t.textFaint, display: 'flex', gap: 14, flexWrap: 'wrap' },
  question: { margin: 0, fontSize: 15, lineHeight: 1.45, color: ({ t }) => t.textHi, whiteSpace: 'pre-wrap' },
  actions: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-start' },
  text: {
    flex: '1 1 320px',
    minHeight: 64,
    fontFamily: 'inherit',
    fontSize: 13,
    padding: 8,
    borderRadius: 4,
    border: ({ t }) => `1px solid ${t.line}`,
    backgroundColor: ({ t }) => t.bg,
    color: ({ t }) => t.textHi,
  },
  done: { fontFamily: fontMono, fontSize: 12, color: ({ t }) => t.good },
  linked: { outline: ({ t }) => `2px solid ${t.amber}`, outlineOffset: 2 },
}));

type Outcome = { ok: true; answer: string; answered: AgentRequest } | { ok: false; message: string; hint?: string };

interface RequestCardProps {
  r: AgentRequest;
  linked?: boolean;
  /** The signed-in person; undefined while it is being read. */
  person: string | null | undefined;
  onAnswer: (r: AgentRequest, answer: string) => Promise<AgentRequest>;
}

function RequestCard({ r, linked, person, onAnswer }: RequestCardProps) {
  const t = useHangarTokens();
  const c = useStyles({ t });
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (linked) ref.current?.scrollIntoView?.({ block: 'center' });
  }, [linked]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>();

  const send = async (answer: string) => {
    setBusy(true);
    try {
      const done = await onAnswer(r, answer);
      setOutcome({ ok: true, answer: done.answer ?? answer, answered: done });
    } catch (e) {
      const err = e as AnswerError;
      setOutcome({ ok: false, message: err.message, hint: err.hint });
    } finally {
      setBusy(false);
    }
  };

  // Whose name the next run would carry is not known yet, so neither is whether the input must be read first.
  const blocked = busy || (!!r.start && person === undefined);
  const left = timeUntil(r.expires_at);
  const from = r.group ? `${shortRef(r.owner)} · team ${shortRef(r.group)}` : shortRef(r.owner);
  return (
    <Card
      ref={ref}
      className={linked ? c.linked : undefined}
      title={r.agent}
      aria-label={`Question from ${r.agent}`}
      aria-current={linked ? 'true' : undefined}
      meta={
        <span className={c.meta}>
          <span title={r.owner}>{from}</span>
          <span title={formatDateTime(r.created_at)}>asked {relativeTime(r.created_at)}</span>
          <span title={formatDateTime(r.expires_at)}>{left ? `expires ${left}` : `expired ${relativeTime(r.expires_at)}`}</span>
          <span title={`session ${r.session}`}>{r.task_id}</span>
        </span>
      }
    >
      <div className={c.body}>
      <p className={c.question}>{r.question}</p>
      {r.start && !outcome?.ok && <BeforeAnswer request={r} start={r.start} person={person} />}
      {outcome?.ok ? (
        <>
          <span className={c.done}>Answered: {outcome.answer}</span>
          {outcome.answered.start && <AfterAnswer request={outcome.answered} />}
        </>
      ) : (
        <div className={c.actions}>
          {r.options.length > 0 ? (
            r.options.map(o => (
              <Button key={o} small disabled={blocked} onClick={() => send(o)}>
                {o}
              </Button>
            ))
          ) : (
            <>
              <textarea
                className={c.text}
                aria-label="Your answer"
                value={text}
                maxLength={4000}
                onChange={e => setText(e.target.value)}
              />
              <Button small disabled={blocked || !text.trim()} onClick={() => send(text.trim())}>
                Send answer
              </Button>
            </>
          )}
        </div>
      )}
      {busy && r.start && <Hint>Sending your answer. This can take a few seconds while the next run starts.</Hint>}
      {outcome && !outcome.ok && (
        <Callout tone="bad" title="Not answered">
          {outcome.message}
          {outcome.hint ? ` ${outcome.hint}` : ''}
        </Callout>
      )}
      </div>
    </Card>
  );
}

const CLOSED = 'That question was closed';

/** The open questions and the kept ones, in the gateway's order (oldest first). */
function withKept(open: AgentRequest[], kept: AgentRequest[]): AgentRequest[] {
  const extra = kept.filter(k => !open.some(r => r.id === k.id));
  if (extra.length === 0) return open;
  return [...open, ...extra].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
}

export function AgentRequestsPage({ onBack }: { onBack: () => void }) {
  const t = useHangarTokens();
  const c = useStyles({ t });
  const requests = useAgentRequests();
  const person = useSignedInPerson();
  // Questions with a start that were answered here: the list drops them at once, their cards stay to follow the start.
  const [kept, setKept] = useState<AgentRequest[]>([]);
  const items = withKept(requests.data ?? [], kept);
  const { answer } = requests;
  const onAnswer = useCallback(
    async (r: AgentRequest, text: string) => {
      const drop = () => setKept(k => k.filter(x => x.id !== r.id));
      // Before the call: the answer is saved seconds before it returns, and a poll in between would take the card away.
      if (r.start) setKept(k => [...k.filter(x => x.id !== r.id), r]);
      try {
        const done = await answer(r.id, text);
        if (!done.start) drop();
        return done;
      } catch (e) {
        drop();
        throw e;
      }
    },
    [answer],
  );
  const [searchParams] = useSearchParams();
  const linkedId = searchParams.get('id') ?? undefined;
  const gone = !!linkedId && !!requests.data && !items.some(r => r.id === linkedId);
  const status = useAgentRequestStatuses(gone && linkedId ? [linkedId] : []).data?.[linkedId ?? ''];
  const read = useRequestOnce(gone ? linkedId : undefined);
  const started = read?.start && read.status !== 'pending' ? read : undefined;
  let goneTitle = 'That question is no longer open';
  if (status?.status === 'answered') {
    goneTitle = `That question was answered${status.answered_by ? ` by ${shortRef(status.answered_by)}` : ''}${status.answered_at ? ` ${relativeTime(status.answered_at)}` : ''}`;
  } else if (status?.status === 'expired') {
    goneTitle = `That question expired ${relativeTime(status.expires_at)}`;
  } else if (status?.status === 'closed') goneTitle = CLOSED;
  if (started?.status === 'answered') {
    goneTitle = `That question was answered${started.answered_by ? ` by ${shortRef(started.answered_by)}` : ''}${started.answered_at ? ` ${relativeTime(started.answered_at)}` : ''}`;
  } else if (started?.status === 'expired') goneTitle = `That question expired ${relativeTime(started.expires_at)}`;
  else if (started) goneTitle = CLOSED;
  return (
    <div className={c.root}>
      <TextLink onClick={onBack}>← All services</TextLink>
      <PageHeader
        title="Agent requests"
        subtitle="Questions Hangar agents asked that you may answer: from your own sessions, or for one of your teams. Agents don't wait for you; each reads your answer when it's ready."
      />
      {requests.error && !requests.data && (
        <Callout tone={requests.error.includes('not configured') ? 'warn' : 'bad'} title="Agent requests are unavailable">
          {requests.error}
        </Callout>
      )}
      {requests.loading && !requests.data && !requests.error && <EmptyNote>Loading…</EmptyNote>}
      {gone && read !== undefined && !started && (
        <Callout tone="neutral" title={goneTitle}>The agent has moved on; nothing is waiting on an answer to it.</Callout>
      )}
      {started && (
        <>
          <Callout tone="neutral" title={goneTitle}>{started.question}</Callout>
          <AfterAnswer key={started.id} request={started} />
        </>
      )}
      {requests.data && items.length === 0 && <EmptyNote>No agent is waiting on you.</EmptyNote>}
      {items.map(r => (
        <RequestCard key={r.id} r={r} linked={r.id === linkedId} person={person} onAnswer={onAnswer} />
      ))}
    </div>
  );
}
