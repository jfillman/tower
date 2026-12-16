import { jsx, jsxs, Fragment } from 'react/jsx-runtime';
import { makeStyles } from '@material-ui/core/styles';
import { autopilotRunPath } from '../AgentMark.esm.js';
import { fontMono, useHangarTokens } from '../brand/tokens.esm.js';
import { TextLink, Callout, Hint, Tile, ColumnLabel, Button } from '../ui/index.esm.js';
import { shortRef } from './useAgentRequests.esm.js';
import { useFollowedRequest, FOLLOW_LIMIT_MS } from './useFollowedRequest.esm.js';

const useStyles = makeStyles(() => ({
  block: { display: "flex", flexDirection: "column", gap: 8 },
  original: { marginTop: 4, fontFamily: fontMono, fontSize: 12, lineHeight: 1.5, color: ({ t }) => t.textHi, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }
}));
const ROUND_LIMIT = "round-limit";
const roundOf = (s) => s.round > 0 && s.max_rounds > 0 ? ` (round ${s.round} of ${s.max_rounds})` : "";
const samePerson = (a, b) => !!b && a.toLowerCase() === b.toLowerCase();
function BeforeAnswer({ request, start, person }) {
  const t = useHangarTokens();
  const c = useStyles({ t });
  if (start.reason === ROUND_LIMIT) {
    return /* @__PURE__ */ jsx(Callout, { tone: "warn", title: "Answering will not start the agent again", children: start.message ?? "This task has used all its rounds. Start the agent yourself to continue." });
  }
  const asker = shortRef(request.owner);
  return /* @__PURE__ */ jsxs("div", { className: c.block, children: [
    start.state === "on_answer" && /* @__PURE__ */ jsxs(Hint, { children: [
      "Answering starts the agent again",
      roundOf(start),
      "."
    ] }),
    start.message && /* @__PURE__ */ jsx(Hint, { children: start.message }),
    person !== void 0 && !samePerson(request.owner, person) && /* @__PURE__ */ jsxs(Fragment, { children: [
      /* @__PURE__ */ jsxs(Callout, { tone: "warn", title: "This will run under your name", children: [
        asker,
        "'s run asked this. If you answer, the agent's next run uses the original input below and runs as you, not as ",
        asker,
        ". Read it first."
      ] }),
      /* @__PURE__ */ jsxs(Tile, { children: [
        /* @__PURE__ */ jsx(ColumnLabel, { children: "Original input" }),
        /* @__PURE__ */ jsx("div", { className: c.original, children: start.input || `The gateway did not send it. Ask ${asker} before you answer.` })
      ] })
    ] })
  ] });
}
const NOTHING_TO_DO = /* @__PURE__ */ new Set(["read"]);
const FAILED = /* @__PURE__ */ new Set(["launch-failed", "refused", "not-allowed"]);
function describeStart(s) {
  const text = s.message ?? void 0;
  switch (s.state) {
    case "started":
      return { tone: "ok", title: `The agent started again${roundOf(s)}`, text };
    case "starting":
    case "on_answer":
      return { tone: "info", title: "The agent's next run is starting", text };
    case "waiting":
      return {
        tone: s.reason === "question-open" ? "warn" : "info",
        title: "The agent's next run is waiting",
        text: text ?? "The gateway gave no reason."
      };
    case "not_started": {
      let tone = "warn";
      if (NOTHING_TO_DO.has(s.reason ?? "")) tone = "neutral";
      else if (FAILED.has(s.reason ?? "")) tone = "bad";
      return { tone, title: "The agent did not start again", text: text ?? "The gateway gave no reason. Start the agent yourself to continue." };
    }
    default:
      return { tone: "neutral", title: "The agent's next run", text: text ?? `The gateway reports "${s.state}".` };
  }
}
function AfterAnswer({ request: initial }) {
  const { request, stopped, again } = useFollowedRequest(initial);
  const { start } = request;
  if (!start) return null;
  const { tone, title, text } = describeStart(start);
  let note;
  if (stopped === "limit") {
    note = `No result after ${FOLLOW_LIMIT_MS / 6e4} minutes, so this page stopped checking. The run can still start without it.`;
  } else if (stopped === "refused") note = "This page can't check for changes, so this may be out of date.";
  let action;
  if (start.state === "started" && start.session) action = /* @__PURE__ */ jsx(TextLink, { to: autopilotRunPath(start.session), children: "Open the run \u2192" });
  else if (stopped === "limit") action = /* @__PURE__ */ jsx(Button, { small: true, onClick: again, children: "Check again" });
  return /* @__PURE__ */ jsx(Callout, { tone: stopped ? "warn" : tone, title, actions: action, children: [text, note].filter(Boolean).join(" ") || void 0 });
}

export { AfterAnswer, BeforeAnswer, describeStart };
//# sourceMappingURL=AnswerStart.esm.js.map
