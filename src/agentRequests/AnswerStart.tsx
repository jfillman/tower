import { makeStyles } from '@material-ui/core/styles';
import type { Theme } from '@material-ui/core/styles';
import { autopilotRunPath } from '../AgentMark';
import { fontMono, useHangarTokens, type HangarTokens } from '../brand/tokens';
import { Button, Callout, ColumnLabel, Hint, TextLink, Tile, type CalloutTone } from '../ui';
import { shortRef, type AgentRequest, type AnswerStart } from './useAgentRequests';
import { FOLLOW_LIMIT_MS, useFollowedRequest } from './useFollowedRequest';

// A question whose answer starts the agent's next run (I-121): what the form says before the answer, and what became of
// that start after it. The gateway decides and words the reasons; a state or reason Tower does not know shows the
// gateway's message. The input, the messages and the names are other people's text: always rendered as text.

const useStyles = makeStyles<Theme, { t: HangarTokens }>(() => ({
  block: { display: 'flex', flexDirection: 'column', gap: 8 },
  original: { marginTop: 4, fontFamily: fontMono, fontSize: 12, lineHeight: 1.5, color: ({ t }) => t.textHi, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' },
}));

const ROUND_LIMIT = 'round-limit';

/** " (round 3 of 10)", or nothing when the gateway could not say. */
const roundOf = (s: AnswerStart) => (s.round > 0 && s.max_rounds > 0 ? ` (round ${s.round} of ${s.max_rounds})` : '');

/** GitHub logins, and so the people the gateway names, differ in case only by how they were typed. */
const samePerson = (a: string, b: string | null | undefined) => !!b && a.toLowerCase() === b.toLowerCase();

/** Above the answer: that it starts the agent again, or why not, and to anyone but the asker what will run as them. */
export function BeforeAnswer({ request, start, person }: { request: AgentRequest; start: AnswerStart; person: string | null | undefined }) {
  const t = useHangarTokens();
  const c = useStyles({ t });
  if (start.reason === ROUND_LIMIT) {
    return (
      <Callout tone="warn" title="Answering will not start the agent again">
        {start.message ?? 'This task has used all its rounds. Start the agent yourself to continue.'}
      </Callout>
    );
  }
  const asker = shortRef(request.owner);
  return (
    <div className={c.block}>
      {start.state === 'on_answer' && <Hint>Answering starts the agent again{roundOf(start)}.</Hint>}
      {start.message && <Hint>{start.message}</Hint>}
      {/* An unreadable identity (null) counts as a colleague: better to show the input than to leave it out. */}
      {person !== undefined && !samePerson(request.owner, person) && (
        <>
          <Callout tone="warn" title="This will run under your name">
            {asker}'s run asked this. If you answer, the agent's next run uses the original input below and runs as you, not as {asker}. Read it first.
          </Callout>
          <Tile>
            <ColumnLabel>Original input</ColumnLabel>
            <div className={c.original}>{start.input || `The gateway did not send it. Ask ${asker} before you answer.`}</div>
          </Tile>
        </>
      )}
    </div>
  );
}

/** Reasons that are not a person's to fix: nothing more was needed. */
const NOTHING_TO_DO = new Set(['read']);
/** Reasons that are a failure or a refusal, not a limit or a hold somebody set. */
const FAILED = new Set(['launch-failed', 'refused', 'not-allowed']);

/** How a start reads after the answer. */
export function describeStart(s: AnswerStart): { tone: CalloutTone; title: string; text?: string } {
  const text = s.message ?? undefined;
  switch (s.state) {
    case 'started':
      return { tone: 'ok', title: `The agent started again${roundOf(s)}`, text };
    case 'starting':
    case 'on_answer': // answered, and the gateway has not got to it yet
      return { tone: 'info', title: "The agent's next run is starting", text };
    case 'waiting':
      return {
        tone: s.reason === 'question-open' ? 'warn' : 'info',
        title: "The agent's next run is waiting",
        text: text ?? 'The gateway gave no reason.',
      };
    case 'not_started': {
      let tone: CalloutTone = 'warn';
      if (NOTHING_TO_DO.has(s.reason ?? '')) tone = 'neutral';
      else if (FAILED.has(s.reason ?? '')) tone = 'bad';
      return { tone, title: 'The agent did not start again', text: text ?? 'The gateway gave no reason. Start the agent yourself to continue.' };
    }
    default:
      return { tone: 'neutral', title: "The agent's next run", text: text ?? `The gateway reports "${s.state}".` };
  }
}

/** Below the answer: what became of the start, followed until it is final. */
export function AfterAnswer({ request: initial }: { request: AgentRequest }) {
  const { request, stopped, again } = useFollowedRequest(initial);
  const { start } = request;
  if (!start) return null;
  const { tone, title, text } = describeStart(start);
  let note: string | undefined;
  if (stopped === 'limit') {
    note = `No result after ${FOLLOW_LIMIT_MS / 60_000} minutes, so this page stopped checking. The run can still start without it.`;
  } else if (stopped === 'refused') note = "This page can't check for changes, so this may be out of date.";
  let action: JSX.Element | undefined;
  if (start.state === 'started' && start.session) action = <TextLink to={autopilotRunPath(start.session)}>Open the run →</TextLink>;
  else if (stopped === 'limit') action = <Button small onClick={again}>Check again</Button>;
  return (
    <Callout tone={stopped ? 'warn' : tone} title={title} actions={action}>
      {[text, note].filter(Boolean).join(' ') || undefined}
    </Callout>
  );
}
