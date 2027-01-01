<div align="center">
  <img src="brand/marks/tower-tile.svg" width="88" height="88" alt="Tower mark" />
  <h1>Tower</h1>
  <p><i>Release orchestration and operational intelligence for Backstage.</i></p>
</div>

Tower is a Backstage plugin that brings visibility and control to cloud-native platforms built on Crossplane, ArgoCD, and Tekton. It provides release orchestration, promotion workflows, and operational dashboards for managing infrastructure-as-code deployments.

Part of the [Hangar](https://github.com/jfillman/hangar) platform. Brand files: [docs/brand/](docs/brand/README.md).

## Highlights

- **It tells you what is wrong, in plain language.** Each environment's Deployments view opens with one sentence:
  *the canary failed and why*, *the image cannot be pulled*, *a container ran out of memory*, *canary in progress,
  step 2 of 4, 50% traffic*, each with what to try first. It reads live Argo CD, Argo Rollouts, pod and event
  signals, worst first, so a real failure is never hidden behind "in progress". See
  [Deployments](docs/deployments.md#plain-language-troubleshooting).
- **Every action explains itself.** A "Which one?" guide for the Argo CD actions, a one-line explanation on every
  Rollout action, confirmations that name what will happen (Force sync lists what it will recreate), and buttons
  you may not use say why.
- **Safe by design.** Tower holds no stored Kubernetes credential.
  - Reads use the Backstage pod's own rotating token.
  - Each write (a Tekton Re-run or Cancel, a release run, a break-glass step) mints a 10-minute token for that action.
  - Tekton writes go through glidepath-api, which authorizes and audits them and creates the run itself; Tower's
    token can't write a PipelineRun. Admission policies hold every write to Glidepath's own shapes; see
    [Cluster credentials](docs/credentials/index.md).

  Changes are pull requests; Argo CD and Rollout
  actions are delegated through one narrowly scoped Argo CD account; owners act on their own apps and Flight
  (upper) environments need an admin for anything that bypasses review; every write is audited. See
  [Security model](docs/security.md).
- **Look inside a pod without exec.** When logs and metrics are not enough, **Debug** opens a recorded, time-boxed
  shell in a hardened debug container: a copy of the pod or the live pod. Ground opens at once; Flight needs a second
  person, or an admin breaking the glass and a review afterwards. Every byte is recorded into an object-locked bucket,
  anchored in Rekor, and plays back in Tower. See [Break-glass debugging](docs/break-glass/index.md).
- **Roll back without guesswork.** Abort a bad canary, then roll back to one of the environment's last five healthy
  releases as an ordinary, gated release PR.

## Features

Tabs, in the order of a change's lifecycle: Overview, Pull requests, Pipelines, Deployments, Releases, Topology,
Images, SLOs, Notifications, Configure (Environments, Shared values, Pipeline). Plus fleet dashboards (Ops Wall, Fleet Grid).

- **Release Records**: structured release history, persisted as git commits, with compare and export; every release gets a tree name (ASPEN, BIRCH...), and a live **Next release** draft shows scope, open PRs, linked issues, candidate images and readiness before anything reaches Flight, with release notes the team writes; release modes (Hand-flown, Assisted) with a sign-off on the production release PR; each record's outcome (clean, rolled back) written back, a changelog, opt-in GitHub Releases, scheduled releases with milestones and Jira links, and a fleet release calendar
- **Release matrix**: which release is live in which environment, along the app's real promotion order
- **Deployments ("Ground Control")**: plain-language troubleshooting, the six-step delivery path per environment, Argo CD Refresh, Sync, Force sync and Terminate, Rollout controls (resume, pause, abort, retry, restart, promote), Roll back
- **Configure** (Environments, Shared values, Pipeline): edit environment values and `cicd.yaml` through a real GitOps PR, never a direct commit
- **SLOs, topology, images, notifications**: burn rate, live objects, artifact catalog, a time-sliced event feed
- **Hangar sign-in page**: the branded first screen (mark, product family, one sign-in box), light and dark, installed with one line; see [Installation](docs/installation.md#sign-in-page)

## Installation

### Prerequisites

- Backstage 1.58+, using the **new frontend system** (`@backstage/frontend-defaults`'s
  `createApp({ features: [...] })` — Tower's own `index.ts` exports a `createFrontendPlugin`
  instance, not a legacy `<Route>`/plugin-router pair)
- Access to a Kubernetes cluster running:
  - ArgoCD (for sync/promotion controls)
  - Tekton Pipelines (for CI/CD visibility)
  - External Secrets Operator (optional, for secret visibility)
  - Crossplane (optional, for resource composition visibility)

### Install Tower into Backstage

Tower is a real, independently-versioned package, not a source folder to copy in. There's no npm
registry - install it straight from a tagged commit on this repo (see `RELEASING.md` for how tags
get cut):

```bash
yarn workspace app add "@jfillman/tower@jfillman/tower#vX.Y.Z"
```

Then register it, and the Hangar sign-in page that ships with it, in `packages/app/src/App.tsx`:

```typescript
import { createHangarSignInModule, githubSignInProvider, towerPlugin } from '@jfillman/tower';

export default createApp({
  features: [
    // ...your other features
    towerPlugin,
    createHangarSignInModule({
      providers: [githubSignInProvider],
      guest: process.env.NODE_ENV === 'development',
    }),
  ],
});
```

That's it - `towerPlugin` declares its own route (`/tower`), sidebar icon, and title; there's no
separate nav-wiring step. The sign-in module replaces Backstage's stock sign-in page, so remove any
other sign-in page module the app registers. Providers, guest and session handling:
[Installation → Sign-in page](docs/installation.md#sign-in-page).

### Configuration

Tower reads cluster configuration from:
- Kubernetes API access (assumes in-cluster or configured kubeconfig)
- ArgoCD API endpoint (configurable via env or backstage.io labels)
- Tekton dashboard URL (auto-discovered or configured)

Example environment variables:

```bash
ARGOCD_API=https://argocd.example.com
TEKTON_DASHBOARD=https://tekton.example.com
CLUSTER_NAME=prod
```

## Development

### Working on Tower itself

This repo builds and tests standalone - it has its own `yarn.lock` and doesn't need a Backstage
app checked out to develop against:

```bash
yarn install
yarn tsc      # type-check
yarn lint
yarn test
yarn build    # produces dist/, same output shape backstage-cli's package build gives any plugin
```

`dist/` is committed. If CI's "Committed dist/ matches the build" check fails, run `yarn build`, or download the
failed run's `dist` artifact (kept 3 days) and replace `dist/` with it, then commit `dist/`.

### Seeing changes in a real Backstage app

There's no live-link/watch mode against a consumer app today - iterate here, then cut a release
(`RELEASING.md`) and bump the pin in the consuming app's `package.json` to try it live.

## Architecture

Tower is a Backstage **frontend plugin** (new frontend system - `createFrontendPlugin` +
`PageBlueprint`, see `src/plugin.tsx`) and consists of:

- **Core Tabs** — Overview, Pull Requests, Pipelines, Deployments, Releases, Topology, Images,
  SLOs, Notifications, Configure (Environments, Shared values, Pipeline)
- **Components** — Release Record UI, pipeline flow visualization, ArgoCD sync controls
- **Hooks** — Data fetching (Kubernetes API, ArgoCD, Tekton), release persistence, environment
  caching
- **Utilities** — YAML editing, log parsing, schema validation
- **Brand** (`src/brand/`) and **shared/pullRequests** — small, self-contained pieces this plugin
  owns outright rather than depending on host-app internals, so it builds and versions on its own

See `docs/` for detailed architecture and implementation notes.

## Related Repos

- [Hangar](https://github.com/jfillman/hangar) — IDP core platform
- [Glidepath](https://github.com/jfillman/glidepath) — CI/CD engine (Tekton, PaC, cosign)
- [Airframe](https://github.com/jfillman/airframe) — Crossplane XRDs and Compositions
- [Backstage](https://github.com/jfillman/backstage) — Backstage base app (Tower is built as a module within)

## License

Copyright 2026 James Fillman. Licensed under the [Apache License, Version 2.0](LICENSE), the same
license as [Hangar](https://github.com/jfillman/hangar). See [NOTICE](NOTICE) for attribution and
[CONTRIBUTING.md](CONTRIBUTING.md) for how to contribute.
