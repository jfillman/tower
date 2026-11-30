# tower

Tower (`@jfillman/tower`) is the Backstage frontend plugin for Hangar: release orchestration, promotion,
break-glass and operational views over Crossplane, Argo CD, Argo Rollouts and Tekton. The `backstage` repo installs
it, pinned by git tag; Tower holds no stored Kubernetes credential and talks to Glidepath's API for writes.

Hangar is an internal developer platform: a Crossplane control plane, Argo CD/GitOps delivery, a Backstage portal
(the Tower plugin plus the backstage app), the Glidepath CI/CD engine, Apron (installs it onto clusters), Airframe
(XRDs, compositions and the app chart) and Autopilot (bounded AI agent workloads).

## Layout

- `src/` the plugin: components, hooks and tests side by side (`*.test.tsx`); subfolders such as `breakglass/`,
  `fleet/`, `provisioning/`, `deployment/`.
- `dist/` the built output, committed (see Releases).
- `config.d.ts` the plugin's config schema.
- `docs/` user and design docs (mkdocs); `docs/design-system.md` governs styling.
- `scripts/` the style ratchet (`style-ratchet.mjs`, `style-ratchet.json`).
- `debug-image/` the break-glass debug container image; `tools/diagrams/` diagram sources.

## Build, test, lint

Yarn 4 (`packageManager` in `package.json`; run `corepack enable`). The commands CI runs in `.github/workflows/ci.yml`
(Node 20, every push and pull request to main), in this order:

- `yarn install --immutable`, `yarn tsc`, `yarn lint`, `yarn ratchet`, `yarn test --ci`, `yarn build`.

`ratchet` fails when local styles redo a kit piece or a class name is used without a style. `debug-image.yml` builds and
signs `tower-debug` when `debug-image/` changes on main.

## Releases and versioning

Distributed as a git-tag dependency: no npm registry, no publish token. The tagged commit must contain the built
`dist/` (nothing builds at install time). `RELEASING.md`: bump `version` in `package.json`, `yarn build`, commit
`package.json` and `dist`, tag `vX.Y.Z`, then bump the pin (`"@jfillman/tower": "jfillman/tower#vX.Y.Z"`) in the
`backstage` repo and reinstall. The latest tag is `v0.121.0`.

## Rules

- Work from an approved spec (its status line says `approved` and gives the date). If your task does not trace to
  one, or the spec does not answer a question you need answered, stop and ask: open an issue in this repository
  labelled `needs-architect` with the question, what you checked and what you would do if you had to choose.
  Decisions that belong to the owner are labelled `needs-james`.
- One task, one pull request. Branch from `main`, never push to `main`, do not merge your own pull request. Follow
  CONTRIBUTING.md, including the sign-off where it asks for it (`git commit -s`).
- No hardcoded cluster names or GitHub owners in code or config: they are configuration.
- Clearance is a separate product. Use it only through its published images, charts, APIs and clients, at a pinned
  version. Never vendor its code or rely on an unpublished detail. Needing a change there goes to the architect.
- Say what is true: done means demonstrated by the acceptance criteria. Name checks you skipped or that fail, and
  separate what you verified from what you assume.
- This repository is public: no account ids, bucket names, real identifiers or business reasoning in files, commit
  messages, pull request text or issues.

## Gotchas

- `dist/` is tracked, not ignored: rebuild it (`yarn build`) before tagging; a tag whose tree lacks the
  current build installs stale code in backstage.
- `RELEASING.md` step 5 says `git push origin main --tags`; under the rules above, release by pull request (the
  v0.121.0 release landed as a merged `release-v0.121.0` PR) and tag the merged commit.
- A new local style or an unstyled class name fails `yarn ratchet`; use the design-system kit first.
- Tower's writes mint a short-lived token per action and Tekton writes go through glidepath-api: do not add a
  stored credential or a direct PipelineRun write.
