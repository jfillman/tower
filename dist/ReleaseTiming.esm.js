import { jsx, jsxs } from 'react/jsx-runtime';
import { EmptyNote, StatusChip } from './ui/index.esm.js';
import { relativeTime } from './shared/format.esm.js';
import { releaseTiming, formatSeconds } from './releaseTimingData.esm.js';
import { Tooltip } from './ui/Tooltip.esm.js';

function completionTone(status) {
  if (status === "Promoted" || status === "FastPromoted") return "ok";
  if (status === "Aborted") return "bad";
  return "neutral";
}
function waitingPart(seconds, inProgress, ended) {
  if (inProgress) {
    return {
      text: seconds === void 0 ? "known once a pause ends" : `${formatSeconds(seconds)} so far`,
      hint: "Manual-pause time: the rollout waited on a person. A pause is added when it ends, so one going on now is not counted yet."
    };
  }
  if (ended) {
    return {
      text: seconds === void 0 ? "not recorded" : `at least ${formatSeconds(seconds)}`,
      hint: "Manual-pause time: the rollout waited on a person. A pause still open when the release ended is not counted."
    };
  }
  return { text: formatSeconds(seconds ?? 0), hint: "Manual-pause time: the rollout waited on a person." };
}
function ReleaseTiming({ timing }) {
  if (timing === void 0) return null;
  const v = releaseTiming(timing);
  if (!v.recorded) {
    let text = "Timing not recorded";
    let hint = "glidepath-api has recorded no timing for this release here. Releases from before Argo Rollouts 1.11 have none.";
    if (v.notStarted) {
      text = "Timing: not started";
      hint = "This release's rollout has not started here, so there is no time to show.";
    } else if (v.syncFailed) {
      text = "Timing not known: sync failed";
      hint = "Argo CD's sync of this release failed, and no timing is known for it.";
    }
    return /* @__PURE__ */ jsx(Tooltip, { title: hint, children: /* @__PURE__ */ jsx(StatusChip, { tone: "neutral", children: text }) });
  }
  const tone = v.inProgress ? "info" : "neutral";
  const unfinished = v.inProgress ? "running" : "no finish recorded";
  const waiting = waitingPart(v.waitingSeconds, v.inProgress, v.endedAs !== void 0);
  return /* @__PURE__ */ jsxs("span", { style: { display: "inline-flex", flexWrap: "wrap", gap: 6 }, role: "group", "aria-label": "Release timing", children: [
    /* @__PURE__ */ jsx(Tooltip, { title: "Rollout start to finish.", children: /* @__PURE__ */ jsxs(StatusChip, { tone, children: [
      "Total ",
      v.totalSeconds === void 0 ? unfinished : formatSeconds(v.totalSeconds)
    ] }) }),
    /* @__PURE__ */ jsx(Tooltip, { title: "Total time minus manual pause: the rollout was moving. Known once the rollout finishes.", children: /* @__PURE__ */ jsxs(StatusChip, { tone, children: [
      "Progressing ",
      v.progressingSeconds === void 0 ? unfinished : formatSeconds(v.progressingSeconds)
    ] }) }),
    /* @__PURE__ */ jsx(Tooltip, { title: waiting.hint, children: /* @__PURE__ */ jsxs(StatusChip, { tone: "neutral", children: [
      "Waiting on approval ",
      waiting.text
    ] }) }),
    v.completionStatus && /* @__PURE__ */ jsx(StatusChip, { tone: completionTone(v.completionStatus), children: v.completionStatus }),
    !v.completionStatus && v.endedAs && /* @__PURE__ */ jsx(StatusChip, { tone: "neutral", children: v.endedAs })
  ] });
}
function ReleaseTimingNote({ timings }) {
  if (!timings.error) return null;
  return /* @__PURE__ */ jsx(EmptyNote, { children: timings.updatedAt === void 0 ? `Couldn't load release timing: ${timings.error}` : `Release timing is stale, last read ${relativeTime(new Date(timings.updatedAt))}: ${timings.error}` });
}

export { ReleaseTiming, ReleaseTimingNote };
//# sourceMappingURL=ReleaseTiming.esm.js.map
