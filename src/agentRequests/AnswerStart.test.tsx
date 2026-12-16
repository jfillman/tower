import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AgentRequestsPage } from './AgentRequestsPage';
import { describeStart } from './AnswerStart';
import { AgentRequestsProvider, POLL_MS, type AnswerStart } from './useAgentRequests';
import { FOLLOW_LIMIT_MS, FOLLOW_MS } from './useFollowedRequest';

// I-121: the answer form of a question whose answer starts the agent's next run. The clock is fake throughout.

const ID = 'h-0123456789ab';
type Reply = { status: number; body: unknown };
let list: Reply;
let one: Reply;
let post: () => Promise<Reply>;
let identity: () => Promise<{ userEntityRef: string }>;
let reads = 0;
const mockApis: Record<string, unknown> = {
  'core.discovery': { getBaseUrl: async () => 'http://be/api/agent-requests' },
  'core.identity': { getBackstageIdentity: () => identity() },
  'core.fetch': {
    fetch: async (url: string, init?: RequestInit) => {
      let r = list;
      if (init?.method === 'POST') r = await post();
      else if (url.includes('/requests/status')) r = { status: 200, body: { items: {} } };
      else if (url.endsWith(`/requests/${ID}`)) {
        reads += 1;
        r = one;
      }
      return { ok: r.status < 300, status: r.status, json: async () => r.body };
    },
  },
};
jest.mock('@backstage/core-plugin-api', () => ({
  ...jest.requireActual('@backstage/core-plugin-api'),
  useApi: (ref: { id: string }) => mockApis[ref.id],
}));

const start = (over: Partial<AnswerStart> = {}): AnswerStart => ({
  input: 'Build the atc app', round: 3, max_rounds: 10, state: 'on_answer', reason: null, message: null, session: null, run: null, ...over,
});
const req = (s?: AnswerStart, over: Record<string, unknown> = {}) => ({
  id: ID, task_id: 't-1', session: 's-1', agent: 'provisioner', owner: 'user:avery', group: 'group:default/team-platform',
  question: 'Is the PR merged?', options: ['yes', 'no'], created_at: new Date().toISOString(),
  expires_at: new Date(Date.now() + 600_000).toISOString(), status: 'pending', answer: null, answered_by: null, ...(s ? { start: s } : {}), ...over,
});
const answered = (s?: AnswerStart) => req(s, { status: 'answered', answer: 'yes', answered_by: 'user:avery' });

const page = (path = '/tower?view=agent-requests') =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <AgentRequestsProvider>
        <AgentRequestsPage onBack={() => {}} />
      </AgentRequestsProvider>
    </MemoryRouter>,
  );
const open = async (path?: string) => {
  let out!: ReturnType<typeof page>;
  await act(async () => {
    out = page(path);
  });
  return out;
};
const pass = (ms: number) => act(async () => {
  await jest.advanceTimersByTimeAsync(ms);
});
const answerYes = () => act(async () => {
  fireEvent.click(screen.getByRole('button', { name: 'yes' }));
});
const as = (login: string) => {
  identity = async () => ({ userEntityRef: `user:default/${login}` });
};

beforeEach(() => {
  jest.useFakeTimers();
  reads = 0;
  as('avery');
  list = { status: 200, body: { items: [req(start())] } };
  one = { status: 200, body: answered(start({ state: 'waiting', reason: 'run-active', message: 'Still going.' })) };
  post = async () => ({ status: 200, body: answered(start({ state: 'waiting', reason: 'run-active', message: 'Still going.' })) });
});
afterEach(() => jest.useRealTimers());

describe('before the answer', () => {
  it('says the answer starts the agent again, and asks nothing more of the person whose run asked', async () => {
    as('Avery'); // a login's case is not a different person
    await open();
    expect(screen.getByText('Answering starts the agent again (round 3 of 10).')).toBeTruthy();
    expect(screen.queryByText('Build the atc app')).toBeNull();
    expect(screen.queryByText('This will run under your name')).toBeNull();
  });

  it('shows a colleague the original input as text, above the buttons', async () => {
    as('riley');
    list = { status: 200, body: { items: [req(start({ input: 'Line one\n<img src=x onerror=alert(1)>' }))] } };
    const { container } = await open();
    expect(screen.getByText('This will run under your name')).toBeTruthy();
    expect(screen.getByText(/runs as you, not as avery/)).toBeTruthy();
    const input = screen.getByText(/Line one/);
    expect(input.textContent).toBe('Line one\n<img src=x onerror=alert(1)>');
    expect(container.querySelector('img')).toBeNull();
    const button = screen.getByRole('button', { name: 'yes' });
    // eslint-disable-next-line no-bitwise
    expect(input.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('takes no answer until it knows who is signed in, and shows the input when it cannot tell', async () => {
    let fail!: (e: Error) => void;
    identity = () => new Promise((_, reject) => {
      fail = reject;
    });
    await open();
    expect((screen.getByRole('button', { name: 'yes' }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => fail(new Error('no identity')));
    expect((screen.getByRole('button', { name: 'yes' }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByText('Build the atc app')).toBeTruthy();
  });

  it("gives the gateway's message at the round limit, and no input: nothing will run", async () => {
    as('riley');
    list = { status: 200, body: { items: [req(start({ round: 10, reason: 'round-limit', message: 'Answers have already started 10 runs.' }))] } };
    await open();
    expect(screen.getByText('Answering will not start the agent again')).toBeTruthy();
    expect(screen.getByText('Answers have already started 10 runs.')).toBeTruthy();
    expect(screen.queryByText(/Answering starts/)).toBeNull();
    expect(screen.queryByText('Build the atc app')).toBeNull();
  });

  it('shows the message of a state it does not know', async () => {
    list = { status: 200, body: { items: [req(start({ state: 'paused', reason: 'new', message: 'Paused for maintenance.' }))] } };
    await open();
    expect(screen.getByText('Paused for maintenance.')).toBeTruthy();
    expect(screen.queryByText(/Answering starts/)).toBeNull();
  });
});

describe('without start', () => {
  it('looks and behaves as before: no hint, no input, no following, and the card goes with the list', async () => {
    as('riley');
    list = { status: 200, body: { items: [req()] } };
    post = async () => ({ status: 200, body: answered() });
    await open();
    expect(screen.queryByText(/starts the agent|under your name|Original input/)).toBeNull();
    await answerYes();
    expect(screen.getByText('Answered: yes')).toBeTruthy();
    expect(screen.queryByText(/next run/)).toBeNull();
    list = { status: 200, body: { items: [] } };
    await pass(POLL_MS);
    expect(screen.queryByText('Answered: yes')).toBeNull();
    expect(screen.getByText('No agent is waiting on you.')).toBeTruthy();
    expect(reads).toBe(0);
  });
});

describe('after the answer', () => {
  it('waits with the reason, keeps the card when the list drops it, and links to the run once it starts', async () => {
    await open();
    await answerYes();
    list = { status: 200, body: { items: [] } };
    expect(screen.getByText("The agent's next run is waiting")).toBeTruthy();
    expect(screen.getByText('Still going.')).toBeTruthy();
    expect(reads).toBe(0);
    await pass(POLL_MS);
    expect(screen.getByText('Answered: yes')).toBeTruthy();
    expect(screen.queryByText('No agent is waiting on you.')).toBeNull();
    expect(screen.queryByRole('link', { name: /Open the run/ })).toBeNull();
    one = { status: 200, body: answered(start({ state: 'started', session: 's 2&x', run: 'r-2' })) };
    await pass(FOLLOW_MS);
    expect(screen.getByText('The agent started again (round 3 of 10)')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open the run →' }).getAttribute('href')).toBe('/autopilot?view=runs&run=s%202%26x');
    const then = reads;
    await pass(10 * FOLLOW_MS);
    expect(reads).toBe(then); // final: no more checks
  });

  it('keeps the card when a poll drops the question while the answer is still being sent', async () => {
    let reply!: (r: Reply) => void;
    post = () => new Promise(resolve => {
      reply = resolve;
    });
    await open();
    await answerYes();
    expect(screen.getByText(/Sending your answer/)).toBeTruthy();
    list = { status: 200, body: { items: [] } };
    await pass(POLL_MS);
    await act(async () => reply({ status: 200, body: answered(start({ state: 'started', session: 's-2' })) }));
    expect(screen.getByText('The agent started again (round 3 of 10)')).toBeTruthy();
  });

  it('shows a refused answer as before and lets the card go', async () => {
    post = async () => ({ status: 409, body: { error: 'already answered by user:riley', rule: 'HR-ANSWERED', hint: 'Each request takes one answer.' } });
    await open();
    await answerYes();
    expect(screen.getByText('Not answered')).toBeTruthy();
    expect(reads).toBe(0);
    list = { status: 200, body: { items: [] } };
    await pass(POLL_MS);
    expect(screen.queryByText('Not answered')).toBeNull();
  });

  it('stops when the page closes', async () => {
    const { unmount } = await open();
    await answerYes();
    await pass(FOLLOW_MS);
    expect(reads).toBe(1);
    unmount();
    await pass(10 * FOLLOW_MS);
    expect(reads).toBe(1);
  });

  it('stops after the limit, says it is still waiting, and checks again when asked', async () => {
    await open();
    await answerYes();
    await pass(FOLLOW_LIMIT_MS + 2 * FOLLOW_MS);
    expect(screen.getByText("The agent's next run is waiting")).toBeTruthy();
    expect(screen.getByText(/Still going\. No result after 30 minutes, so this page stopped checking/)).toBeTruthy();
    const then = reads;
    await pass(10 * FOLLOW_MS);
    expect(reads).toBe(then);
    one = { status: 200, body: answered(start({ state: 'started', session: 's-2' })) };
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    });
    await pass(0);
    expect(reads).toBe(then + 1);
    expect(screen.getByRole('link', { name: 'Open the run →' })).toBeTruthy();
    expect(screen.queryByText(/stopped checking/)).toBeNull();
  });

  it('stops on a 404 and keeps what the answer said; a gateway error is tried again', async () => {
    await open();
    await answerYes();
    one = { status: 502, body: { error: 'down' } };
    await pass(2 * FOLLOW_MS);
    expect(reads).toBe(2);
    expect(screen.queryByText(/can't check/)).toBeNull();
    one = { status: 404, body: { error: 'not found' } };
    await pass(FOLLOW_MS);
    expect(screen.getByText("Still going. This page can't check for changes, so this may be out of date.")).toBeTruthy();
    await pass(10 * FOLLOW_MS);
    expect(reads).toBe(3);
  });
});

describe('a linked question that is no longer open', () => {
  const path = `/tower?view=agent-requests&id=${ID}`;
  beforeEach(() => {
    list = { status: 200, body: { items: [] } };
  });

  it('says how its start went', async () => {
    one = { status: 200, body: answered(start({ state: 'started', session: 's-2' })) };
    await open(path);
    expect(screen.getByText('That question was answered by avery')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open the run →' })).toBeTruthy();
    expect(screen.queryByText(/The agent has moved on/)).toBeNull();
  });

  it('says a question was closed with its run', async () => {
    one = { status: 200, body: req(start({ state: 'not_started', reason: 'session-ended', message: 'A person ended the run.' }), { status: 'closed' }) };
    await open(path);
    expect(screen.getByText('That question was closed')).toBeTruthy();
    expect(screen.getByText('A person ended the run.')).toBeTruthy();
  });

  it.each([['a 404', { status: 404, body: {} }], ['a question without start', { status: 200, body: answered() }]])('says what it always did for %s', async (_, reply) => {
    one = reply;
    await open(path);
    expect(screen.getByText('That question is no longer open')).toBeTruthy();
    expect(screen.getByText(/The agent has moved on/)).toBeTruthy();
  });
});

describe('describeStart', () => {
  const say = (state: string, reason: string | null, message: string | null = 'Why.') => describeStart(start({ state, reason, message }));

  it.each(['run-active', 'clearance-unreachable', 'rate-limited', 'groups-unknown', 'hold-unknown', 'run-backend', 'starting'])('waiting: %s', reason => {
    expect(say('waiting', reason)).toEqual({ tone: 'info', title: "The agent's next run is waiting", text: 'Why.' });
  });
  it('waiting on another question is amber: it needs a person', () => {
    expect(say('waiting', 'question-open').tone).toBe('warn');
  });
  it.each(['starting', 'on_answer'])('%s: starting', state => {
    expect(say(state, null, null)).toEqual({ tone: 'info', title: "The agent's next run is starting", text: undefined });
  });
  it.each([
    ['held', 'warn'], ['round-limit', 'warn'], ['session-ended', 'warn'], ['expired', 'warn'], ['trigger-removed', 'warn'],
    ['input-too-large', 'warn'], ['ended', 'warn'], ['not-allowed', 'bad'], ['refused', 'bad'], ['launch-failed', 'bad'],
    ['read', 'neutral'], ['a-new-reason', 'warn'],
  ])('not started: %s', (reason, tone) => {
    expect(say('not_started', reason)).toEqual({ tone, title: 'The agent did not start again', text: 'Why.' });
  });
  it('gives an unknown state its message, or its name', () => {
    expect(say('queued', 'x')).toEqual({ tone: 'neutral', title: "The agent's next run", text: 'Why.' });
    expect(say('queued', null, null).text).toBe('The gateway reports "queued".');
  });
  it('leaves out a round the gateway could not give', () => {
    expect(describeStart(start({ state: 'started', round: 0, max_rounds: 0 })).title).toBe('The agent started again');
  });
});
