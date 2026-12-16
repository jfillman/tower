# Agent requests

Hangar agents sometimes need a person to decide something: roll back or not, which option to take. They ask through
Clearance (the `human.request` tool), and Tower shows you the questions you may answer.

## Where to find them

- **The corner chip.** On every Tower page, a chip in the top-right corner says how many questions are waiting on
  you; click it to open Agent requests. A new question that arrives while Tower is open also shows a short toast.
- **Tower home → Agent requests →**, with the same count, and **For you** ([for-you.md](for-you.md)), which leads
  with the questions waiting.
- **A notification** is sent for each new question (it lists under For you). Its link opens Agent requests on that
  question, outlined and scrolled to; if the question is no longer open, the page says whether it was answered (and
  by whom) or expired.

## Who sees a question

Clearance decides, not Tower. You may answer a question when either is true:

- you own the agent's session (you started it), or
- you are in the agent's owning team (its definition's `owner`, a catalog group such as `team-platform`).

So a question from a run that no person started (an event-triggered agent) still reaches its team.

## Answering

- If the agent offered options, each one is a button. Otherwise write your answer and press **Send answer**.
- One answer per question: whoever answers first wins. A late answer says who already answered.
- A question expires with the agent's session; an expired one disappears from the list. One whose answer starts the
  agent again (below) is kept longer, for as long as the agent's definition says.
- Agents don't wait for you. Each reads your answer when it next checks (`human.request.get`).

## When your answer starts the agent again

Some agents end after asking, and your answer starts their next run in the same task. The form then says **Answering
starts the agent again (round 3 of 10)**. The round counts the runs that answers have started in this task. At the limit
the form says that answering will not start the agent again: your answer is still saved, and you start the agent yourself.

**The next run acts as the person who answers.** If a colleague's run asked the question, the form says **This will run
under your name** and shows the task's original input. Read it before you answer. If several questions are open, the run
acts as whoever answers last.

After you answer, the card stays and says what became of the run:

| It says | Meaning |
|---|---|
| **The agent's next run is starting** | Nothing to do |
| **The agent's next run is waiting** | The reason is below it: the run that asked is still going, another of its questions is open, or a check is being tried again |
| **The agent started again** | **Open the run →** opens it in Autopilot |
| **The agent did not start again** | The reason is below it, for example a hold, the round limit, or that the run that asked read the answer itself. This is final: start the agent yourself if you still need it |

The page checks every 10 seconds while it is visible, for up to 30 minutes. Then it says it stopped; **Check again**
continues. The run does not depend on the page: you can close it, and the notification's link shows the result later.

Clearance records every answer (`human.answer`) with who gave it and that it came through Tower.

## For admins

The page and its notifications need the backstage backend's `agent-requests` plugin (`agentRequests.ts`) configured:

| Setting | Value |
|---|---|
| `tower.clearance.baseUrl` (`TOWER_CLEARANCE_URL`) | Clearance's routed people API, e.g. `http://clearance.hangar-dev.local`. Unset: the page says the feature is not configured and nothing polls |
| `tower.clearance.tokenFile` | default `/var/run/secrets/hangar/clearance/token`: a projected service-account token for audience `clearance`, read on every call |

Clearance must accept Tower as a delegate: its gateway's `TOWER_ISSUER`, `TOWER_SERVICE_ACCOUNTS` (Tower's service
account) and `CLEARANCE_DELEGATES` (apron `55-autopilot/clearance`). The backend polls every minute, asking Clearance
per catalog user, and notifies each person once per question (table `agent_request_notified`). Each notification is
scoped `agent-request:<id>` and links to `?view=agent-requests&id=<id>`. Clearance lists pending questions only, so
the backend remembers each question it saw (table `agent_request_seen`: its expiry, and who answered when the answer
went through Tower) and answers `GET /api/agent-requests/requests/status?ids=` with pending, answered, expired, closed or
unknown for For you. For a question that is neither open nor answered through Tower it asks the gateway, and guesses from
the expiry when the gateway can't say.

To follow the run an answer starts, the page reads `GET /api/agent-requests/requests/<id>`, which asks the Autopilot
gateway for that question as the signed-in person. With a backend or gateway that does not have the route, the card keeps
what the answer returned and says it can't check for changes. A gateway that sends no `start` with a question leaves the
page as it was. The backend allows an answer at least 20 seconds, because the gateway waits up to 5 for the run to start;
a proxy in front of the gateway must allow that too.
