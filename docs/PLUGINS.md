# The plugins in detail

[Back to the README](../README.md)

What each one does, how it works and what it needs. Every package also has its own README and an `AGENTS.md`.

## `dsh-todo`

A task tab scoped to the workspace you're working in, so each project keeps its own backlog instead of one global pile. It is a **sprint/roadmap list, not a checklist**: each task carries a status, a priority, and optional release and sprint labels.

**What you get.** A tab beside Chat and Trajectory. Tasks move through real workflow states — `backlog · todo · in-progress · blocked · done` — changed from a pill on the row, because a boolean can't express the two things a standup actually asks: what is moving, and what is stuck. Priority is `P0`–`P3` as a chip, with only P0/P1 coloured so the list flags what's urgent instead of turning into a rainbow. **Release** (`1.5` or `0.5.1`, what ships together) and **sprint** (`24`, when it's worked) are deliberately separate numeric axes — a release takes up to three numbers so a patch gets its own label, a sprint is a single decimal, neither admits alpha, and they sort by version semantics (`1.10` above `1.9`) with no releases table to administer. **Group by** None · Status · Release · Sprint · Priority gives collapsible sections with their own progress bars; grouping by status is a kanban board without drag-and-drop. Clicking a title opens a **task detail modal** (description, status, priority, labels, due date) where **Done is the save** — the only control that refuses to proceed on an invalid label, while Esc, the backdrop and the X always let you out and discard it; the chevron still gives a cheap in-row peek, and double-click renames inline. Due dates are stored as **calendar days**, so "due the 14th" reads as the 14th in every timezone; overdue is flagged red, due-today amber. Completed work is **archived, not deleted** — an item carries an optional `archivedAt` stamp whose *presence* is the archived state, so there's one source of truth and no way to store an archived item without a date. Every irreversible action goes through a confirmation dialog that quotes the task by name.

**Suggest.** A button in the tab header scans the workspace and proposes concrete next tasks — unresolved `TODO`/`FIXME`/`HACK` comments, features the docs promise but the code does not implement, and modules with no tests — each with a rationale, a priority and a `file:line` pointer where there is one. Tick the ones worth doing and **Add selected** files them into the backlog; until then they are proposals, stored nowhere. **Refresh** returns genuinely new ideas because every title already shown joins the exclusion set alongside the existing backlog. The scan runs as a background session that writes a result file the modal polls, on a bounded digest rather than the repository — so it spends tokens, and it is never automatic.

**CLI.** The package ships a `dsh-todo` binary so an AI agent can shell out and manage the same list you see in the tab — no profile, no session, no running server:

```bash
npx dsh-todo list --open --json
npx dsh-todo add "Fix token refresh" --priority p0 --release 1.5 --due 2026-03-14
npx dsh-todo update t1a2 --status in-progress --sprint 24
npx dsh-todo done t1a2 && npx dsh-todo archive
```

It targets a workspace **directory** (`--workspace`, default cwd) and talks to the same SQLite file the host uses, which is safe by construction: SQLite's file lock refuses a writer that lands inside another process's transaction, and the CLI sets a `busy_timeout` so it waits for the harness to commit rather than failing. Verified live — the CLI wrote while a running server held its handle and the API returned the new task with no restart. Ids accept any unambiguous prefix, an empty value clears a field (`--release ""`), and invalid values are refused rather than dropped — nothing is written. Every `--json` payload leads with `ok`, so an agent never infers the verdict from the shape: success carries the stored task back for confirmation, and a refusal carries `field`, `expected` and `got` alongside the message. Exit codes are distinct: `0` ok, `2` usage, `3` not found.

**How it works.** `TodoService extends TypertRemoteService` registers under the cordis key `dshTodo` and owns one SQLite database per project at `<workspace>/.dsh/todo.db`, resolved through `workspaceRegistry`. Writes use optimistic concurrency: every `replace` states the `revision` it observed, and the host rejects a stale write with `ok:false, code:'revision-conflict'` and the current list, rather than silently clobbering. A legacy central `~/.dsh/storages/dsh_todo.json` is migrated on first read.

**Endpoints.** `POST /api/dshTodo/list` → `{ list: { items, revision, updatedAt } }`; `POST /api/dshTodo/replace` → the new list or a revision conflict; `POST /api/dshTodo/scanDigest` → the bounded workspace digest a scan reasons over; `POST /api/dshTodo/readSuggestions` → `pending` until the scan's result file lands, then `ready` with the parsed suggestions or `error`, consuming the file either way. All four take a single parameter named `request`.

The task shape is `{ id, title, description?, status, priority, release?, sprint?, dueDate?, createdAt, completedAt?, archivedAt? }`. `status` is the source of truth — there is no separate `done` flag to fall out of sync — and only the status transition writes `completedAt`. Absent optional fields are absent *keys*, never `''`. Existing v1 databases are migrated **in place** on first open: `CREATE TABLE IF NOT EXISTS` doesn't add columns to a table that already exists, so each new column is added with `ALTER TABLE` after consulting `PRAGMA table_info`, then `title` is backfilled from the old `text` and `done = 1` becomes `status = 'done'`. The v1 columns are still written on every insert, so a downgrade still reads a sane list. `src/db.ts` is shared by the host and the CLI on purpose — a second copy of the migration is the one duplication that could genuinely corrupt a database.

**Requires.** `workspaceRegistry` from `dsh-base`, which `@deepseek-ai/dsh-web-app` composes by default. The CLI requires none of it.

---

## `dsh-git`

**npm:** [`@dennisrongo/dsh-git`](https://www.npmjs.com/package/@dennisrongo/dsh-git)

Source control for the workspace, without leaving the harness. Read what changed,
stage it, let the model write the commit message, and push — in the tab you are
already looking at, against the same repository your agent is editing.

**What you get.** A Changes tab showing branch, upstream ahead/behind, and a file list split into staged and unstaged, with per-row stage/unstage/discard and a diff pane. An **✦AI message** button drafts a commit message from the staged diff through the harness's own `llm` service, then `Commit all` commits. Recent history is listed underneath. A directory that isn't a repository reports `repo: false` and offers `Initialize repository` rather than erroring.

**Branches, merge, stash and worktrees.** The branch name in the header is a menu: switch branches, create one, merge another into it, or delete one. A third **Repo** tab lists your stashes (push / pop / apply / drop) and your worktrees (add / remove / prune). Every worktree row has an **Open** button that registers the directory as a workspace and switches to it — a worktree you can see but cannot get into is just a list.

**Worktrees go beside the project, named `<project>-<branch>`.** Type a branch and the path fills itself in: `feature/login` in `myproj` suggests `../myproj-feature-login`, which puts the worktree next to the project on disk *and* next to it in dsh's workspace list. Slashes are flattened, because `../myproj-feature/login` would quietly create a `myproj-feature` directory with the worktree buried inside it. The suggestion is editable and stops auto-filling as soon as you type your own path.

**The model names the branch, not the path.** Type a rough description in the branch box — "fix login retry" — hit ✦, and it becomes `fix/login-retry`, with the path following as `../myproj-fix-login-retry`. Naming is a judgement call worth a model; deriving a path from a branch is arithmetic with one right answer, so a regex does that. It fails soft in exactly the way you'd want: no provider configured, or any error, leaves your text untouched with the reason in the log strip — typing the name yourself is always the shortest path.

**A worktree can fork from a branch other than the one you're on.** The form carries a **from** select over the local branches, defaulting to the current one — git's own default, and the common case, but it means a worktree created while sitting on `feature-test` forks from `feature-test`, which is occasionally not what you wanted. The path is prefilled with a readable `adjective-noun` name (`../myproj-brave-otter`), so "just give me a worktree" needs no typing at all, and an empty branch box creates a new branch from that generated name — a worktree cannot check out a branch that is already checked out somewhere else, so reusing the current one is not an option git would allow. Rows for the **main** worktree and the one you are currently in carry no Remove button: git refuses both, and on Windows it refuses the second with a file-lock `Permission denied` that reads like a bug in the tab. Removing a worktree that dsh has registered as a workspace offers to remove that workspace too.

Paths resolve **like a terminal opened at the repository root** — `../worktree-test` creates `GitHub/worktree-test`, exactly where `git worktree add ../worktree-test` would put it. A path landing *inside* the repository is refused: a checkout doesn't belong in the project, and whether it would even be clean depends on that project's `.gitignore`. The form shows the resolved absolute path live as you type, so "where is this going to go?" is not a question you answer by trying it.

Two behaviours are deliberate. **A merge is allowed to conflict.** Rather than refusing anything non-fast-forward, the tab leaves the repository mid-merge and shows a banner with Abort and Continue; the conflicts appear in the Changes list you already use, and staging a file marks it resolved — git's own model. The banner keys off a `merging` flag rather than off "are there conflicts", because a merge whose conflicts are all resolved has none left and is still unfinished. And **nothing is ever auto-stashed.** Switching branches with uncommitted work lets git refuse, then offers a "Stash changes and switch" button; an auto-stash whose later pop conflicts strands work behind a state you never chose to enter.

None of this costs the polling loop anything. `status` gained `merging`, `mergeHead` and `stashCount` without gaining a single git process — the first two are filesystem checks on `MERGE_HEAD` and `MERGE_MSG`, the third counts the `refs/stash` reflog (git's stash *is* that reflog), and the three repository directories now come back from one `rev-parse` call instead of one each. The branch, stash and worktree lists are fetched lazily when you open the menu or the Repo tab, never polled.

**The layout is responsive to the tab, not the window.** The diff sits beside the file list when there's room and below it when there isn't, switched by a **container query** (`@container dshgit (min-width: 720px)`) — the tab is resized by the shell's own sidebar and panels independently of the viewport, so the width that matters is its own. Opening a diff never moves a row: the list's column width is reserved in both states, so the first click can't reflow and re-truncate every filename under the pointer. While a patch is in flight the pane shows a **skeleton shaped like a diff** — shimmering meta/hunk/add/del bands sized off the real 18px diff line — rather than a spinner, which would blank a large surface; the shimmer animates `background-position`, never a transform or a box dimension, so it can't shift layout, and `prefers-reduced-motion` flattens it. Clicking down a list starts overlapping requests, so each is stamped with a monotonic sequence and a stale reply is discarded rather than painted under the wrong filename. Icons are inline 16px SVGs on a matching `0 0 16 16` viewBox in 20px buttons, which keeps file rows at 32px.

**How it works.** `GitService extends TypertRemoteService` under the cordis key `dshGit`, shelling out to `git` in the workspace directory. Writes are **serialised per repository root** through an internal queue, so two tabs can't interleave a stage and a commit. Paths from the client go through `assertSafePath`, which refuses absolute paths and `..` escapes. Untracked files have no diff for git to produce, so their contents are synthesized into a `/dev/null` patch — otherwise clicking a new file would show a blank pane and look broken. `push` without a remote fails as data (`{ ok: false, output }`), not an exception.

**The list updates itself, without polling git.** An edit from your agent, your editor,
or a terminal `git checkout` appears in about a second with no refresh click. Doing that
the obvious way — re-reading `status` on a timer — would spawn four git processes per
second per open tab. Instead the host watches the repository with `fs.watch` and keeps a
monotonic **change token**; the tab polls a `changeToken` endpoint that answers from that
counter without running git, and re-reads the full status only when the token moves.
Measured against a live harness: **52 ms per poll vs 141 ms for `status`**, with no git
process spawned on the poll path. Hidden tabs don't poll at all, and a `focus` handler
re-checks the instant you look, so the idle cost is zero.

Three details are what make that safe rather than merely fast. The `.git` filter is an
**allowlist**, because merely *reading* a repository touches `.git/objects` — with a
denylist the tab's own status read bumps the token and the feature feeds itself forever
on an idle repo. High-churn directories (`node_modules`, `dist`, `.next`, …) are ignored,
so a dependency install doesn't spam the watcher. And the debounce has a **maximum wait**,
because a pure trailing-edge debounce is a starvation bug: a watch-mode build re-arms it
forever and the list would stay stale for exactly as long as work is happening.

**Endpoints.** `status`, `diff`, `commitFiles`, `commitDiff`, `stage`, `commit`, `init`, `sync`, `suggestMessage`, `changeToken`, `refs`, `branch`, `merge`, `stash`, `worktree`, `suggestBranch`, `stashFiles`, `stashDiff` under `POST /api/dshGit/<method>`, each taking one parameter named `request`.

**Requires.** `workspaceRegistry` and `llm` (both composed by `dsh-base`) and `agentDefaultModel` for message drafting.

---

## `dsh-weather`

Current conditions pinned across the top of the web UI: temperature, condition, location, a short hourly outlook, humidity and wind. It centres on the span no docked overlay has claimed, so it moves aside for the plan panel and mission control instead of sitting under them.

**How it works.** A pure-consumer client plugin registering into the additive `shell.overlay` slot — no host service, no endpoints, no API key. It fetches [Open-Meteo](https://open-meteo.com/) directly from the browser (CORS-enabled). Readings are always fetched in **Celsius** and converted at render time, so the °F/°C toggle needs no refetch; the choice persists in `localStorage["dsh-weather:unit"]` and defaults to °F. Location resolves from `localStorage["dsh-weather:location"]`, then a geo-provider chain, then a hard fallback to New York; every network path degrades to a visible error state rather than throwing into the shell.

**Accessibility is deliberate:** the unit toggle is a real `<button>` with an `aria-label`, the bar is `aria-live="polite"`, focus is styled via `:focus-visible`, and `prefers-reduced-motion` disables the refresh spinner.

---

## `dsh-headless-plus`

The stock headless app answers one task and exits, with no way to choose a model or continue a conversation. This replaces it.

| Stock headless | `headless-plus` |
|---|---|
| `dsh --profile headless "task"` | unchanged |
| — | `--model provider/model` — per-invocation model override |
| — | `--resume <session-id>` — continue a persisted session |
| — | `--resume latest` / `--continue` / `-c` — continue this workspace's most recent session |
| — | `--session-info` — print the new session id on stderr at exit |

```bash
dsh --profile headless-plus --model anthropic/claude-sonnet-4-6 "refactor the auth module"
dsh --profile headless-plus --continue "now add tests"
dsh --profile headless-plus --resume session-6f2ca6dc-… "pick up where we left off"
```

**How it works.** Two rows replace the two stock ones: a startup row that owns the flag family via `ctx.cmdlineArgs` (each app owns its own flags, so this doesn't collide with the launcher), and a runner row that receives the parsed task by injection. Resuming goes through the public `ctx.agents.resume()` with `ResumeAgentOptions`; `--resume latest` maps the workspace to its session directory using the same slug rule as `dsh-session-persistence-jsonl`. Model overrides go through `ctx.agentDefaultModel`. Note the folder is `plugins/dsh-headless-plus` but the package is `@dennisrongo/dsh-headless-plus`, and a mount row takes the package name.

---

## `dsh-superpowers`

Makes the [Superpowers](https://github.com/obra/superpowers) methodology mandatory-first for every agent in a profile, rather than a skill the model may or may not reach for.

**How it works.** Upstream delivers its bootstrap through a SessionStart hook that must re-fire on `startup|clear|compact`. dsh has no hook shell, but its system prompt is a layered, ordered section registry that is **reassembled after compaction** — so one registered section covers all three upstream trigger points for the life of the session, with no gap where the bootstrap can fall out. It sits at order `-50`, just before persona.

**A second, unrelated section: "offer choices as choices".** dsh can already render a real picker — `ask_user_question` takes `options[]` with a label and a one-line description, plus `multi_select`, and the shipped question UI turns that into a radiogroup or a checkbox group. What it cannot do is turn prose into controls: a structured surface exists only for an actual `question/requested` frame, and a tool call can only happen *during* a turn. So an answer that ends "A or B?" in markdown stays markdown forever, and you pay for it by typing a reply the model then has to interpret. This section asks for the tool in exactly that moment, recommended option first. It stands down in plan mode, where dsh's own rules make `exit_plan_mode` the single interaction and say so in terms that override later guidance. It is hand-written rather than read from the clone, and registered whether or not that clone exists — `askWithOptions: false` drops it.

**It also serves the skills themselves.** The prompt section tells the model to invoke skills before responding; the catalog is what makes them nameable, and the two used to fail independently. A machine with the section but no catalog is the worst state of the three — the model is told to use skills, has no list of what exists, guesses a name, and reports that skills are missing, while loading by exact name works the whole time. So the plugin registers a skill provider as well, at rank 550 (below `dsh-skills`' 600, so the curated library wins a name collision).

**Resolution, first hit wins:** `superpowersRoot` → `SUPERPOWERS_ROOT` → a probe of common clone paths under `$HOME` → a **bundled snapshot** of the 14 upstream skills (`obra/superpowers@b36e082`, MIT). A real clone always wins, so `git pull` + a profile restart remains the update path when you have one; the snapshot is only the floor that makes a fresh machine work, because dsh reports a missing skills root as an empty list rather than an error. Refresh it with `node scripts/vendor-superpowers.mjs`, which refuses a dirty clone so the recorded provenance cannot become a lie.

Already junctioning the skills into `<agentsHome>/skills`? Set `skillProvider: false`, or they are listed twice:

```bash
node scripts/link-superpowers-skills.mjs     # --dry-run to preview, --restore to undo
```

---

## `dsh-skills`

Turns the [`@dennisrongo/skills`](https://www.npmjs.com/package/@dennisrongo/skills) library into an installable catalog, so a fresh machine gets every skill from one command:

```bash
dsh plugin --profile <name> add @dennisrongo/dsh-skills
```

**Why this is a plugin and not a link script.** Skills are normally dropped into `<agentsHome>/skills` and discovered from there — which is what `link-superpowers-skills.mjs` above does, and it is the right tool for keeping an *already installed* catalog fresh. But it is not an install path: it presumes `~/.agents/skills` exists, and **nothing in the harness creates it**. A missing root is discovered as an empty list rather than an error, so a fresh machine gets a silently empty catalog and no diagnostic. Making the library an npm dependency of a plugin hands that whole problem to pnpm, which already solves it — and `dsh plugin` is a thin pnpm forwarder, so `update`, `outdated` and `remove` all work.

**How it works.** `ctx.skills.registerProvider` publishes a second, independent skill provider serving every `skills/<name>/SKILL.md` in the resolved library. Registration files into the profile's **global** layer, which every agent preset's scope chain includes, so one row reaches every agent without touching the presets' own `skill-filesystem` rows. A nearer layer still wins outright, so a project's `.dsh/skills` shadows a library skill of the same name — the library is a baseline, not an override.

**Nothing is vendored.** Bodies are read when the catalog is collected, and resolution runs `skillsRoot` → `DSH_SKILLS_ROOT` → the packaged dependency → a probe of common clone paths under `$HOME`. Point `skillsRoot` at a working clone and edits land with no reinstall.

---

## `dsh-mission-control`

One glass panel over the whole agent fleet, floating above the stock web UI.

**What you get.** A `shell.overlay` dashboard, docked as a right rail, with a **Fleet** list of every session (root and subagents) grouped by workspace and showing running / waiting / done, a **swarm tree** of coordinator → worker lineages, a **stats strip** (session count, running, subagents, waiting-on-you), estimated **token burn** broken down by model, and a **permission inbox** surfacing sessions blocked on `approval` / `question` / `plan-review`.

**Stage** is a full-screen takeover — press it and the rail swaps for a live grid of tiles, one per session that is running, waiting on you, or was touched inside the activity window (`30m` / `2h` toggle), busiest first. A tile carries the session's live conversation and answers a pending permission **in place**, so you never lose the tab you came from; Esc or × returns to the panel. Because Stage covers the whole viewport it also spans DSH Desktop's 36px window-drag strip, which swallows clicks before hit-testing — its bar clears that band and every control opts out with `data-dsh-no-drag`.

A **settings drawer** persists to `localStorage` (bad shapes fall back to defaults, and a storage failure degrades to in-memory rather than throwing): sessions listed per workspace group, fleet sort order, and an optional **pomodoro timer** in the footer with configurable work / short-break / long-break lengths and a desktop notification on phase change. The timer itself is also mirrored to the host cell so it survives a Desktop restart; the drawer keys stay origin-local.

**How it works.** Fleet rendering is a pure consumer on public faces only — `ctx.sessions.list` and `ctx.workspaces.list` as ObservableSnapshots bridged into React, `sessionStats` projections (turns / steps / llmMs / decodeTokens), and `PendingInteraction` off the session summaries. No tools, no presets. One minimal host service, `dshMissionControl`, owns a single opaque JSON cell at `<DSH_HOME>/storages/dsh-mission-control.json` so the pomodoro survives a DSH Desktop restart: Desktop serves the UI from an ephemeral port per launch, and localStorage is origin-scoped, so without the host cell every restart was a fresh website. The client owns the envelope shape; the host never parses it. Without the host half (an older install) the panel degrades to localStorage. CSS is namespaced `dshmc-`, and control metrics are CSS custom properties so the 400px rail's compact sizing and Stage's full-screen sizing derive from one set of tokens rather than diverging.

**Endpoints.** `POST /api/dshMissionControl/load` → `{ state }` (a string or `null`); `POST /api/dshMissionControl/save` → `{ ok: true }`. Both take one parameter named `request`.

---

## `dsh-theme`

A **Themes** page in Settings: twelve curated palettes — Bumble Bee, Catppuccin, Citron, Claude, Everforest, Gruvbox, Nord, One, Rosé Pine, Sakura, Solarized, Tokyo Night — eight accent colours, a **contrast** slider and a **UI scale** slider, and a font axis whose two non-default entries — Geist Mono and JetBrains Mono — **ship inside the bundle** as data URLs, so they render identically everywhere with nothing to install. One choice sets both the interface and the code face. Hovering a theme swaps its one-line description for its full authored palette, so you can read the colours without applying it. Picking any of them previews across the whole app immediately; nothing is saved until you press Apply, and Revert or closing the modal puts back what was committed.

Every theme ships **both** palettes, so it layers over your existing Light/Dark/System choice rather than replacing it. Flip appearance in General and the theme swaps variant; leave it on System and it follows the OS.

**How it works.** Four independent `ctx.theme.overrideTokens` layers — palette (110 tokens), accent (17), font (2), scale (1). The runtime keeps one layer per source and replaces it wholesale when the same source overrides again, which is the entire preview mechanism: no stacking bookkeeping and no way to leak a half-applied palette. Because layers compose per token, theme × accent × font × scale costs the sum of those lists rather than their product. The accent drives the send button — the one control prominent enough to carry a theme's identity — and because that button hardcodes a white icon, each accent passes through a solver that finds the nearest shade clearing 3:1 both for the icon on the fill and for the fill against the page; an accent that already clears both is used unchanged. The font layer is two tokens because one choice drives both faces: all ~200 of the harness's composed typography tokens read `var(--dsw-font-family)`, and `--ds-font-family-code` covers code. Both non-default faces are bundled as data URLs, so they render identically everywhere with nothing to install. A **contrast** slider pushes surfaces and text apart while leaving the palette's accent and state colours untouched, and a **UI scale** slider zooms the whole interface.

Selection rides a **cookie**, deliberately. DSH Desktop serves the UI from a new ephemeral port every launch and `localStorage` is origin-scoped, so a localStorage-only plugin forgets your theme on every Desktop restart — the same trap that gave `dsh-mission-control` its host half. Cookies are not isolated by port, so the choice survives the relaunch; localStorage is kept as a fallback. The settings document was rejected because its writes silently no-op on a non-loopback connection. A first-paint bootstrap inlined by the tiny host half stops the shell flashing the stock palette on load — measured at roughly half a second without it, and it reads the cookie first so the fix holds on the Desktop too.

**Adding a theme is data.** One file of ~15 colours per variant in `src/themes/`, one line in the catalogue; the builder derives every custom property the harness reads, and the test suite enforces WCAG contrast floors on all of them and reports every failure at once. See the [package README](../plugins/dsh-theme#adding-a-theme).

---

## `dsh-hooks`

**npm:** [`@dennisrongo/dsh-hooks`](https://www.npmjs.com/package/@dennisrongo/dsh-hooks)

Attach a shell command to a lifecycle point. Block a tool call, feed the model context, format a file after an edit, or get told when the agent stops — configured, not coded.

dsh already had the lifecycle. `tools/pre-execute` is a waterfall returning `allow | deny | ask`; `tools/post-execute` can block a settled result or attach model-facing context; `agent/pre-step` can reject or rewrite the messages entering a step; `agent/turn-stopping` can steer an agent back into work. What it had no way to do was attach a **command** to any of that from configuration. This plugin is that runner and nothing more — it owns no policy, and with an empty config it is inert.

**Eight events, Claude Code's names.** `PreToolUse` · `PostToolUse` · `UserPromptSubmit` · `SessionStart` · `SessionEnd` · `Stop` · `SubagentStop` · `Notification`. `UserPromptSubmit` is gated to steps that actually claimed a user-sourced message, because `agent/pre-step` fires on *every* step — without the gate a prompt hook would run once per tool round-trip.

**The protocol is Claude Code's, so your existing hook scripts run unchanged.** JSON payload on stdin, exit 0 allows, exit 2 blocks with stderr as the reason, structured `hookSpecificOutput` on stdout for `permissionDecision` and `additionalContext`. Hooks are handed `DSH_PROJECT_DIR`, `DSH_SESSION_ID` and `DSH_HOOK_EVENT` — plus `CLAUDE_PROJECT_DIR` as the same value, so a ported script finds its project without edits. Those names have to be passed explicitly: the subprocess seam scrubs *all* `DSH_*` and credential-shaped variables out of a child's ambient environment, and the spec's explicit `env` is the documented opt-in.

**Two configuration layers, and they are additive.** A `dsh-hooks` settings namespace (so `$DSH_HOME/settings.yaml`, schema-validated, live-reloading) plus `<workspace>/.dsh/hooks.json` that a repo can commit. Every matching hook from both runs — a checked-out repository cannot silently disable your global guard by declaring an empty list for the same event. The project document is read per dispatch and cached against `mtime+size`, so an edit takes effect with no restart and no watcher handle held open per workspace. `matcher` is a real regex over the tool name; an invalid one matches **nothing** and warns once, because one typo must not become a hook that fires on every call in the session.

**Failure is fail-open, deliberately.** `tools/pre-execute` is awaited before every dispatch, so a hanging hook would stall the session: the deadline is owned by the runner (never the hook), expiry escalates through the seam's tree-scoped `terminate`, and a crash or timeout is not a denial unless the entry sets `failClosed: true`. One broken hook bricking every tool call is the failure mode that makes people delete their hooks entirely — a security gate opts into `failClosed` and accepts that breaking it stops the work; a formatter does not. `Stop` gets a second guard: it passes `stop_hook_active` faithfully, and caps consecutive hook-driven continuations at five for the hook that ignores it.

**Two Claude Code capabilities dsh cannot express, both reported rather than dropped.** Tool arguments cannot be rewritten — `PreToolDecision` is `allow | deny | ask`, and the registry's own docs say input rewriting is excluded because arguments are already logged and presented; a hook returning `updatedInput` gets a warning naming the alternative. And `SessionEnd` cannot block teardown, because `agent/disposed` is emit-mode. A hook that believes it sanitized an argument it never changed is worse than one that cannot try.

**The same signals also suggest a skill.** A chip strip in `conversation.input.dock` names a skill you could run next — from what is on disk (a `.csproj`, a `next` dependency, a shadcn `components.json`), from a trigger phrase your prompt matched in a skill's own description, and from what the turn just did (three source edits and no test run, or a `git commit`). Clicking a chip writes `/skill-name ` into the composer, which is exactly what picking it from the slash menu does; `▶` runs it, `×` dismisses it for the session. Every rule carries a **pattern**, resolved against `ctx.skills.list()` for your agent's scope — so no chip ever names a skill this deployment does not have, and one you have already used is never suggested again. The heuristics are cheap regexes on purpose: a false positive is one ignorable chip, and a rule you can predict is one you can silence (`hints.disableRules`).

**Endpoints.** `POST /api/dshHooks/describe` → every hook in force across both layers with the document each came from; `POST /api/dshHooks/recent` → the last 200 settled runs with exit codes, durations and output tails; `hints` / `hintsToken` / `dismissHint` → the chip strip, where `hintsToken` is an in-memory counter that moves only when the computed list actually changes, so the 1.5s poll costs nothing on an idle session. All take a single parameter named `request`.

**Requires.** `ctx.tools` and `ctx.subprocess`. `ctx.settings`, `ctx.workspaceRegistry` and `ctx.skills` are used when present and deliberately not injected — this cordis has no optional-inject form, so listing them would make the plugin never mount in a deployment that composes none of them. Without a skill registry the strip simply stays empty.

---

## `dsh-plan-board`

**npm:** [`@dennisrongo/dsh-plan-board`](https://www.npmjs.com/package/@dennisrongo/dsh-plan-board)

Plans that outlive the scrollback. Every plan the agent presents through `exit_plan_mode` is written to `<workspace>/.dsh/plans/` as markdown, a window opens so you can read it at full size, and a **Plans** tab keeps the history with each plan's outcome.

dsh already has plan mode, and it is good: `dsh-plan-mode` logs a `plan/mode` event that survives resume and fork, registers `/plan`, and presents the complete markdown for Approve / Keep planning. What it does not do is **keep** the plan. The markdown exists only inside the tool-call event in the session log — scroll past it and it is gone, it is not a file you can diff or commit, and the reviewer's feedback exists only as the text of a thrown error. The most reviewed artefact in the session was the least durable one.

**Files, not rows.** `<workspace>/.dsh/plans/20260829T121500123-add-a-hook-lifecycle.md`, markdown with a small metadata block, so a plan can be opened in an editor, diffed, committed, or handed to someone who is not running the harness. `dsh-todo` keeps a database because a task list is rows; this is the other case. The metadata is JSON-per-line rather than YAML: it reads the same, but it has to survive a model-written title and free-form human feedback full of quotes and newlines, which is exactly where a hand-rolled YAML subset eventually breaks.

**The capture point is `tools/execute`, not `tools/pre-execute`.** `next()` runs the tool body — the call that blocks on the human — so wrapping it is what makes the *outcome* observable: the plan is written `pending` before, and settled to `approved` or `rejected` after, with the rejection feedback lifted out of the error the tool threw. `pre-execute` sees the plan but never the answer.

**Two ways a plan is captured, because most sessions never enter plan mode.** Explicitly, from `exit_plan_mode`, which carries the real review outcome. Implicitly, from a fenced ````plan block in an assistant message (four backticks, so the plan's own code blocks cannot end it early) — a system-prompt section this plugin registers asks the model to mark plans that way, so detection is exact rather than a heuristic that would fire on any answer with a heading and a list. Unfenced plans are simply not captured, and every assistant message carries a **Pin as plan** action for that case. Implicit plans are stored as *Proposed*: no review was raised, so they are not labelled "Awaiting review".

**The plan docks beside the chat, taking its right half and pushing it aside** rather than covering it — closable, and only present while the session actually has a plan. It is a `shell.overlay` entry rather than a tab, and that is not a style choice: views render one-at-a-time (`only: <active id>`), so an inactive tab is not mounted and cannot open itself when a plan appears. But an overlay is not a layout sibling of the chat either, so the panel measures the conversation column and pushes it with an inline `padding-right`. It anchors on `[data-slot="conversation"]` because slot names are the documented API while the class names beside them are hashed per build, and a `MutationObserver` re-applies the push if a React re-render drops it. The Plans tab remains as the history browser.

**It approves without owning the question service.** `exit_plan_mode` presents through `ctx.userQuestions.ask()`, and that service documents **one active provider per context** — the shipped question UI holds it, and registering a second one would hijack every question in the harness, not just plan reviews. It never does. A raised question also reaches the browser as a pending-interaction carrier on the session's conversation snapshot, and the *carrier* owns the answer: the panel reads `sessions.binding(id).session.getSnapshot().pending`, narrows it with the same rules the shipped decision card uses, and calls `respond()`. Two remote controls for one wait — whichever answers first settles it, and the other gets a `not-pending` receipt it reports rather than swallows. **Revise** goes down the same channel: `exit_plan_mode` treats free text as keep-planning before it looks at the button, so an edited plan cannot be approved — it is sent back as feedback and presented again.

Freshness rides a **change token** like `dsh-git`'s, but here it is a plain in-memory counter — this process is the only writer, so there is no `fs.watch` and no handle per workspace. Polling stops while the document is hidden. Plan bodies never ride the list: `list` returns metadata only, so 200 plans do not ship a megabyte of markdown to draw a sidebar. Markdown renders to **React elements**, never `dangerouslySetInnerHTML` — a plan is model-written text that may quote something off the internet — and links render as `label (url)` rather than as anchors, so a model-authored destination stays inspectable and inert. Writes go through a temp file and `rename`: the plan you are about to approve is exactly the file that must not be half-written.

---

## `dsh-memory`

**npm:** [`@dennisrongo/dsh-memory`](https://www.npmjs.com/package/@dennisrongo/dsh-memory)

A `/remember` command that writes a fact into the instruction hierarchy dsh already reads, and a **Memory** tab that shows which of those files the loader actually kept.

This one is deliberately small, because dsh already has the read half and it is more capable than it looks. `dsh-agent-instructions` loads the user-global `$DSH_HOME/AGENTS.md`, then every `AGENTS.md` and `CLAUDE.md` from the project root down to the session's directory, plus `.local` overlays, deduplicated per directory, budgeted by bytes, pulling in nested files as the agent touches them — and sessions are already bound to workspaces by canonical path.

**What was missing was writing and seeing.** There is no `#`-style capture, so a fact learned mid-session is one you retype by hand later. And the byte budget silently omits files: a file that exists, is discovered, and is dropped for budget looks exactly like a file the agent is ignoring for no reason — with the shipped `code` preset's 64 KiB budget, which a real monorepo reaches.

**Capture.** `/remember <fact>` files it under a `## Memories` heading in `<projectRoot>/AGENTS.md`; `--local` targets the gitignored `AGENTS.local.md` overlay and `--user` the machine-wide `$DSH_HOME/AGENTS.md`. The reply always names the exact path — "saved" would leave you guessing which of four candidate files it landed in. A second fact joins the existing list rather than starting a new one, and nothing a human wrote is ever moved: the new item goes at the end of *that section*, not after whatever heading happens to be last.

**Inspection.** The tab lists every discovered file in model precedence order with its size, `not loaded` when the budget dropped it, and `cut to 96 B` when it survived truncated. Both facts come from the loader's own `discoverBaselineInstructionFiles` and `loadBaselineInstructions` — nothing here reimplements the walk, because an inspector that drifts from the loader is worse than none: it is trusted precisely when it contradicts you.

**Not a second memory store.** A parallel fact database beside the instruction files would mean two things to keep in sync, two precedence orders, and a place for facts to hide from a loader that already works.

---

Every package carries an `AGENTS.md` with its endpoints, mount row, dev loop and a verification recipe. See [AGENTS.md](../AGENTS.md) for the repo as a whole.
