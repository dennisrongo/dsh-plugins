# Harness compatibility

[Back to the README](../README.md)

| | Verified against |
|---|---|
| **DSH Desktop** | `0.10.0` |
| **dsh (harness)** | `0.1.7-rc.2` — the copy DSH Desktop 0.10.0 bundles |
| **dsh (CLI, global)** | `0.3.0-rc.5` on Node 24.24.0 |

**Desktop `0.10.0` requires the codec-fix releases of the six host plugins:**
`@dennisrongo/dsh-git` ≥ 0.5.1, `dsh-hooks` ≥ 0.2.1, `dsh-memory` ≥ 0.1.3,
`dsh-mission-control` ≥ 0.5.2, `dsh-plan-board` ≥ 0.3.2, `dsh-todo` ≥ 0.5.3.
Older releases of those six fail to boot on Desktop 0.10.0 (see the
2026-10-03 entry); older Desktop and CLI versions are unaffected either way,
because the fixed codecs carry both era's members.

Older harnesses are not pinned or tested. Because dsh is a preview, a
plugin here is expected to break on upgrade rather than warned about in advance;
what follows is the running record, newest first.

## What broke, and when

**2026-12-26 — dsh CLI 0.3.0-rc.5.** The CLI skips bundles whose DSH peer
ranges exclude the running version. Use this checkout for 0.3. The web plugins
now load the slot renderer and use Cordis context types. Session navigation
moved to `uiWorkspace.openSession`, and background views must retain their
session bindings. Hooks reads plugin configuration on 0.3 and still watches
the settings namespace on older hosts. Headless Plus provides the startup
values needed by the sandbox policy.

Run `node scripts/verify.mjs --port=<port> --token=<token>` against a profile
with a workspace to check all six host services. Set `DSH_HOME` to that
profile’s home for workspace discovery.

**2026-10-03 — DSH Desktop 0.10.0 (dsh 0.1.7-rc.2).** Two changes, one of them
ours:

1. **Every host service refused to register, and the harness refused to boot.**
   `dsh-typert-loader` 0.1.7 changed the strict-codec contract: a codec is no
   longer a `schema` (a zod v4 instance the loader validates and the gateway
   parses through) but a **`create()` factory** returning the schema, which
   `requireStrictCodec` demands as a function and the gateway calls as
   `codec.create().parse(value)` (`dsh-api-gateway`, `decode()`). All six host
   manifests here predate that, so `validateTypertManifest` threw for the first
   invocation of each, `auditStartupEntries` failed the entry, and the host
   exited before serving anything:

   ```
   typert-loader: @dennisrongo/dsh-todo invocation
   "@dennisrongo/dsh-todo#dshTodo/list" parameter codec has no create() factory
   … 6 typert contributor(s) failed to register
   [desktop] Harness entry failed during startup; stopping immediately
   ```

   The fix carries **both** members — `schema` for dsh ≤0.1.5 (whose loader
   requires a zod instance and whose gateway parses `codec.schema.parse(...)`)
   and `create: () => schema` for 0.1.7+ — in the one `descriptor()` builder
   each plugin's `src/remote.ts` shares between its host and client faces.
   Neither era's validator rejects the other's member, so one build serves both
   surfaces and stays backward-compatible; the CLI at 0.1.5-rc.3 was still
   booting on `schema` the whole time. Fixed in **`dsh-git` 0.5.1,
   `dsh-hooks` 0.2.1, `dsh-memory` 0.1.3, `dsh-mission-control` 0.5.2,
   `dsh-plan-board` 0.3.2, `dsh-todo` 0.5.3** — until those are published,
   market installs of the older releases still fail to boot on Desktop 0.10.0.
   Verified by importing every built manifest through the Desktop bundle's own
   `validateTypertManifest`, then scratch-booting the bundled harness against a
   throwaway `DSH_HOME` with the profile plugins junctioned at this repo: all
   six services answer `ok:true` on 0.1.7-rc.2.

2. **Plugin deployment moved to enforced "generations" — dev links no longer
   reach the Desktop.** 0.10.0 migrates profile plugins into
   `profiles/.generations/live/<pkg>+<version>+<hash>/node_modules/<pkg>`
   snapshots, with the profile's `node_modules/@dennisrongo/<pkg>` symlinked
   there and `dsh.desktop.generationProjection` in the profile manifest naming
   the generation each plugin must use. At every app start a repair ENFORCES
   that projection, and it owns every layer you might try to repoint — each of
   these was tried and reverted within one app start:

   - `dev-link.ps1` junctions at the profile entry → the repair restores the
     generation symlink (the junction never survives a restart).
   - `dsh plugin add link:<repo>` (with the profile's own pnpm 10 via
     `corepack pnpm@10.34.5`) rewrites the dependency and symlink correctly —
     but the CLI does not know `generationProjection`, so the app reprojets
     the manifest back to version pins and restores the old generations.
   - Junctioning INSIDE a generation snapshot (the profile symlink chains
     through it) → the repair re-materialises the generation content itself,
     replacing the junction with a fresh copy of the recorded build.

   What the repair DOES respect is a generation whose own pnpm lockfile
   records the install — the existing generations are `file:` installs of a
   staged source copy (their `node_modules/.pnpm/lock.yaml` says so), which
   pnpm materialises as a copied directory. **`scripts/desktop-generations.mjs`
   mints generations that way from this repo's builds** — a `file:` install
   pointing straight at the package, with `generation.json` carrying the local
   source path — then wires the ids into the projection, `desired.json`, the
   manifest deps/overrides and the node_modules entries, so every layer the
   repair checks agrees and there is nothing to revert. Verified end to end:
   the app boots and all six host services answer `ok:true`. A minted
   generation is a COPY, so it does not self-deploy — re-run the script (then
   restart the Desktop) after host-half rebuilds. The `dsh` CLI surface keeps
   the old dev-link workflow unchanged.

   For other people's machines none of this applies: they install from the
   market, which only sees **published** versions — during this break the
   profile held `dsh-plan-board` 0.3.0 while 0.3.1 was already published, so
   even published fixes wait for the user's update click.

   Also observed: with the CLI at 0.1.5-rc.3 and the Desktop at 0.1.7-rc.2, the
   anchors point at a dsh **two prereleases older** than the one that runs them
   (`dev-link.ps1` reports 244 desktop-bundle vs 2 npm-host shared deps). The
   scratch boot above ran exactly that skew and every service mounted — these
   plugins are manifest-driven, so the per-copy WeakMap identity concern in
   `dev-link.ps1`'s header still does not bite. Keep an eye on it anyway: that
   note predates any real divergence.

   And two tooling fixes rode along: `verify.mjs --port` now authenticates
   (`--token=<t>` from the launch URL, exchanged for the session cookie — a
   plain fetch loses the 302's `Set-Cookie`, so the mint reads the redirect
   response directly), and its `/plugins/<pkg>/client.js` fetch is gone —
   `dsh-client-modules` serves that route only under a revision (`?rev=…`),
   so a bare fetch 404s by design and the old check was reporting a defect
   that never existed.

**2026-09-16 — DSH Desktop 0.9.0 (dsh 0.1.5-rc.2).** Three separate breaks, two
of them ours:

1. **The harness would not boot at all.** Not a plugin in this repo: DSH
   Desktop's own bundled `dshmarket` imports `installSettingsSection` and
   `settingsNamespace` from `@deepseek-ai/dsh-settings`, and dsh deleted both
   (`dshmarket`'s own source dates this to `0.1.2-alpha.1`). A missing ESM named
   export is a SyntaxError at module evaluation, so the loader failed the entry
   and the host exited 1:

   ```
   dsh: plugin tree failed to load: … The requested module
   '@deepseek-ai/dsh-settings' does not provide an export named
   'installSettingsSection'
   ```

   `dshmarket` 1.45.1 inlines the helper and fixes it. The catch is that the
   profile only receives that version once plugin migration completes — and
   migration was being aborted by the next two items, which left the profile
   pinned to `dshmarket` 1.36.0. Anything that blocks migration therefore
   presents as this crash, whatever the real cause. Read the
   `migration failed, restoring the pre-upgrade profile: <reason>` line in
   `%APPDATA%\dsh-desktop\logs\harness.log`; the reason is the actual bug.

2. **`dsh-skills` aborted plugin migration.** 0.9.0 validates every generation's
   required dependencies with a bare `require.resolve`. `@dennisrongo/skills` is
   a bin-only CLI package — no `main`, no `exports`, no `index.js` — so it does
   not resolve that way and migration failed closed:

   ```
   @dennisrongo/dsh-skills failed peer validation: @dennisrongo/skills does not
   resolve from the generation or installation closure
   ```

   Fixed in **`dsh-skills` 0.1.1** by declaring the catalog an
   `optionalDependency`, which matches how the plugin already treats it — it
   resolves the manifest subpath and falls back to `skillsRoot`, then
   `DSH_SKILLS_ROOT`, then a clone probe. pnpm still installs it, so the catalog
   ships unchanged.

3. **`dsh-plan-board`'s panel slid underneath `dsh-mission-control`'s rail.**
   The shell slot for the conversation column was renamed `conversation` →
   `main.conversation`. The lookup missed, `useDock` fell through to its
   no-column branch, and that branch pinned `right: 0` to the viewport — putting
   the whole panel under the 400px rail instead of beside it. Nothing logged;
   it only showed up as clipped text. Fixed in **`dsh-plan-board` 0.3.1**: the
   slot name is now a candidate list (newest first), and the fallback honours a
   frame reservation too, so the next rename degrades to a slightly-wrong width
   instead of a buried panel.

**2026-09-04 — `@deepseek-ai/dsh-client-runtime` removed from the dsh install.**
Seven plugins (`dsh-git`, `dsh-memory`, `dsh-mission-control`, `dsh-plan-board`,
`dsh-theme`, `dsh-todo`, `dsh-weather`) import `ClientContext` from it as a
**type-only** import. `anchor.mjs` now reports `MISS … is not in the dsh
install` for each, and `tsc` fails with `TS2307`, plus `TS7006` fallout where
parameters lose their inferred types. **CI has been red since this date** and
the last green run was 2026-09-02.

*Status: open, and deliberately so.* The import is types-only — it is erased at
build time, every runtime suite passes, and all eleven packages build and ship
correctly. Fixing it means either vendoring the type or dropping to `unknown`
across seven plugins, which is worth doing deliberately rather than under a
release. Two knock-on effects are worth knowing:

- `pnpm run typecheck` fails locally for the same reason. Compare against a
  stash before blaming your own change.
- Anchor symlinks created while the package still existed were left **dangling**
  in seven plugins' `node_modules/@deepseek-ai/`. On Windows that broke DSH
  Desktop 0.9.0's migration preflight (`ENOENT … stat … dsh-client-runtime`),
  which is how it contributed to the boot failure above. Delete them; the
  current `anchor.mjs` skips a missing package rather than re-creating the link,
  so they do not come back.
