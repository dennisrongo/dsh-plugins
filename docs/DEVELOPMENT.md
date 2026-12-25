# Development

[Back to the README](../README.md)

Set up a clone first: [INSTALL-FROM-CLONE.md](INSTALL-FROM-CLONE.md).

## Build and test

```bash
pnpm install          # all packages
pnpm run build        # pnpm -r --if-present run build
pnpm run test         # pnpm -r --if-present run test
```

Client-half edits deploy on a **browser refresh**; host-half edits need a **profile restart**. Registering a *new* `./typert` export needs a full restart either way — the loader caches its per-package verdict for the process lifetime.

`pnpm run test` also runs `check-type-scale.mjs` and `check-tokens.mjs` across every plugin —
one type scale (11/12/13/14/16/20/24 px) and no `var(--dsw-*)` naming a token the harness does
not define. A misspelt token never errors: CSS falls back to the second argument and silently
stops following the theme. The `.githooks/pre-commit` hook runs the same two.

It runs `check-suites.mjs` first, which fails any plugin that declares no `test` script.
That check exists because `pnpm -r --if-present run test` **skips such a package silently** and
still reports success — which is how `dsh-skills` shipped eleven releases with no tests while
`pnpm test` passed throughout.

Each package also ships **opt-in probes that are not part of `pnpm test`** — mostly headless
Chrome against the *built* bundle, asserting things a unit test cannot see: that opening a diff
does not move a row, that the branch menu stacks above the panes, that the todo modal clears
DSH Desktop's window-drag strip, that the git watcher wakes on a real commit. They are listed
in each package's `AGENTS.md`. Two are worth knowing about before you run them:
`dsh-todo`'s `test:agent` drives a **real model** (needs credentials, runs in a throwaway
`DSH_HOME`), and `dsh-mission-control`'s `test:installed` reads **machine state** — the copies
a profile actually serves — rather than anything the repo owns.

The root `postinstall` re-links profiles after every install (see [step 5](INSTALL-FROM-CLONE.md#5-optional-link-for-live-editing)).

Workspace configuration lives in `pnpm-workspace.yaml`: pnpm 11 ignores `pnpm` blocks in `package.json`, build permissions are `allowBuilds` (a map, not the older `onlyBuiltDependencies` list), and `autoInstallPeers` is off because the `@deepseek-ai/*` peers are dev-preview and partly unpublished.

One trap worth knowing: DSH Desktop runs a **profile-repair install** on startup that prunes this repo's per-package `node_modules` — which takes `zod` with it and makes the harness refuse to boot (`Cannot find package 'zod'`). Recovery is `pnpm install` at the root, whose `postinstall` re-links the profiles.

The other trap has no recovery that cheap: **never point `DSH_HOME` at a home another harness is already using.** Testing against DSH Desktop's home while the app is open corrupts the sessions the app has open — silently, across workspaces, and you only find out at a later restart when the history refuses to load. A different `--profile` does not help: `sessions/` is a sibling of `profiles/`, so every profile shares one session store. Use a throwaway `DSH_HOME`, or query the running app's own `/api` endpoint instead of starting a second harness. Repair is possible but manual — see [TROUBLESHOOTING.md](../TROUBLESHOOTING.md#never-run-two-harnesses-against-one-home).

## Repository layout

```
plugins/     one self-contained package each (pnpm workspace members)
scripts/     verify.mjs                    — check the plugins against your installed dsh
             anchor.mjs                    — point each package's @deepseek-ai at that dsh
             host-deps.mjs                 — locate the installed dsh (shared by the two above)
             dev-link.mjs                  — postinstall entry; dispatches to .ps1 / .sh
             dev-link.ps1                  — anchor + junction into profiles (Windows)
             dev-link.sh                   — anchor + symlink into profiles (macOS/Linux)
             check-type-scale.mjs          — one type scale across every plugin
             check-tokens.mjs              — every var(--dsw-*) must be a real token
             check-suites.mjs              — every plugin must declare a test script that runs
             link-superpowers-skills.mjs   — link an upstream superpowers clone's skills

AGENTS.md            repo conventions and the rules that are not obvious
TROUBLESHOOTING.md   harness-level failure modes, mostly silent ones
```

`dsh-todo`, `dsh-git` and `dsh-weather` were consolidated here from standalone repos.

## CI

`.github/workflows/ci.yml` runs on every push to `main` and every pull request: install,
anchor the peers against a real dsh, build, typecheck, `pnpm run test`, and then a
`git diff --exit-code` that fails if the **committed `lib/` bundles no longer match their
sources**. The harness loads `lib/`, not `src/`, and those bundles are committed — so a stale
one ships code that was never reviewed.

Until it existed the suites ran only inside `publish.yml`, which is to say at release time,
after the code was already merged. The `.githooks/pre-commit` hook runs the same checks
locally, but it validates the working tree and `--no-verify` skips it; this runs against the
real commit on a clean machine.

## Publishing

`.github/workflows/publish.yml` publishes every package that isn't already on npm at its
current version, so a re-run after a partial failure is safe. It installs the harness and runs
`scripts/anchor.mjs` first (the tests can't resolve the peers otherwise), then build, test and
`verify.mjs`, and publishes with npm provenance.

Trigger it by publishing a GitHub release — the tag must match the package versions — or
manually via `workflow_dispatch`, which also takes a dist-tag and a dry-run toggle.

It needs an `NPM_TOKEN` secret **on this repository**: Actions secrets are write-only and
cannot be shared between user-account repos, so a token set elsewhere isn't visible here.
