# Installing from a clone

[Back to the README](../README.md)

Clone if you want to edit the plugins or run the tests.

## Prerequisites

```bash
node --version     # 22+
pnpm --version     # 11+
npm i -g @deepseek-ai/dsh
dsh --version
```

These plugins declare their `@deepseek-ai/*` packages as **peers** and deliberately don't install their own copies — they resolve to the ones inside your global `dsh` install. Step 5 is what wires that up.

> **Using DSH Desktop only?** You don't need the CLI to install or run the plugins — steps 3, 4 and 6 work against the desktop's own profiles. You only need a copy of the harness packages for this repo's tooling (tests, typecheck, live editing), and you can point at the ones the desktop already bundles instead of installing the CLI:
>
> ```powershell
> $env:DSH_HOST_DEPS = "$env:LOCALAPPDATA\Programs\DSH Desktop\resources\app\node_modules\@deepseek-ai"
> ```
>
> Verified working: anchoring resolves to the desktop bundle rather than the npm host. Keep it consistent — don't anchor against the bundle while a CLI profile serves the same plugin, or the two surfaces load different physical copies of the harness packages.

You also need the harness itself configured with a model provider before any of this is
useful — that's dsh's own setup (`~/.dsh/settings.yaml` and credentials), not something these
plugins touch.

## 1. Clone and build

```bash
git clone https://github.com/dennisrongo/dsh-plugins.git
cd dsh-plugins
pnpm install
pnpm run build      # rebuild lib/ from src/
```

`pnpm run test` and `pnpm run typecheck` need step 5's anchoring first — `dsh-todo`'s smoke
test imports `@deepseek-ai/cordis` directly, and on a bare clone that fails with
`ERR_MODULE_NOT_FOUND`. Build works without it (the harness packages are marked external).
If you want the tests before touching a profile, run just the anchoring half now:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\dev-link.ps1 -IdentityOnly
pnpm run test
```

## 2. Pick or create a profile

A profile is a directory under `$DSH_HOME/profiles/<name>` holding a `package.json` and a `cordis.patch.yml`. The CLI uses `~/.dsh`; DSH Desktop keeps its own `DSH_HOME` — on Windows that's `%APPDATA%\dsh-desktop\harness`, and the desktop logs the path it booted with at startup if you need to confirm it.

`web` and `headless` have built-in templates, so installing into them creates the directory, its manifest, an empty `cordis.patch.yml`, and the pnpm settings below. **Any other name you must scaffold yourself** — two files:

```json
// <profile>/package.json
{
  "name": "dsh-profile-my-web",
  "private": true,
  "dsh": {
    "profile": { "bundles": ["@deepseek-ai/dsh-base", "@deepseek-ai/dsh-web-app"] }
  }
}
```

```yaml
# <profile>/pnpm-workspace.yaml — do not skip this
packages:
  - .

nodeLinker: hoisted
autoInstallPeers: false
```

That second file is what dsh writes for its own template profiles, and `autoInstallPeers: false` matters: these plugins declare the harness packages as peers, and with auto-install on, pnpm fetches its own copies from npm — at versions that don't even match the declared ranges, since the published `@deepseek-ai/*` releases lag the version bundled with `dsh`. You end up with duplicate harness packages in the profile and a latent module-identity problem.

Use `@deepseek-ai/dsh-headless` instead of `dsh-web-app` for a headless profile. Don't edit `cordis.yml` — it's generated; `cordis.patch.yml` is your layer.

## 3. Install the plugins

`dsh plugin` forwards to pnpm inside the profile directory:

```bash
dsh plugin --profile web add \
  "file:C:/absolute/path/to/dsh-plugins/plugins/dsh-todo" \
  "file:C:/absolute/path/to/dsh-plugins/plugins/dsh-git" \
  "file:C:/absolute/path/to/dsh-plugins/plugins/dsh-weather" \
  "file:C:/absolute/path/to/dsh-plugins/plugins/dsh-mission-control"
```

On Windows use a **native absolute path with forward slashes** — the MSYS `/c/...` form fails with `LINKED_PKG_DIR_NOT_FOUND`.

Each package declares `dsh.bundle`, so `dsh plugin` registers it as a profile layer and prints
the package it added. (If you see `declares no dsh.bundle — installed as a plain dependency`,
you're on an older version of that plugin and will need a manual row.)

> **DSH Desktop:** same command with the desktop's profile. If that profile's `node_modules` was created by a different pnpm major you'll get `ERR_PNPM_UNEXPECTED_STORE`; edit the profile's `package.json` by hand instead and let step 5 supply the live module.

## 4. Nothing to mount — but read this if you're upgrading

Each package declares `dsh.bundle`, so `dsh plugin add` appends it to the profile's
`dsh.profile.bundles` and it **self-mounts**. One entry brings up both halves of a plugin: the
host service and the browser tab. Restart the profile and it's live.

> **Breaking change from earlier versions of these plugins.** They used to require a hand-written
> `insert:` row in your profile's `cordis.patch.yml`. That row is now a **duplicate** of the one
> the bundle provides, and the harness treats that as fatal:
>
> ```
> Error: dsh: plugin tree failed to load: failed to apply loader entry include
> (cordis:include): duplicate loader entry id: dsh-weather
> ```
>
> If you have rows for `dsh-weather`, `dsh-todo`, `dsh-git`, `dsh-mission-control`,
> `superpowers`, `headless-plus-startup` or `headless-plus-runner` — or the
> `headless-startup` / `headless-runner` disables, which `dsh-headless-plus` now
> carries itself — **delete them**.
> Check with `dsh --profile <name> --dump-config`, which labels each row with the layer it came
> from; you want exactly one per plugin.

You still edit `cordis.patch.yml` to **configure** a row, which is what a bare `id:` is for:

```yaml
# pin the superpowers clone instead of letting the plugin probe for it
- id: superpowers
  config:
    superpowersRoot: /absolute/path/to/superpowers
```

`dsh-superpowers` **no longer needs a clone** — it ships a pinned snapshot of the 14
[obra/superpowers](https://github.com/obra/superpowers) skills and serves them itself, so the
config row above is optional. Point `superpowersRoot` at a clone when you want that clone to be
authoritative; it takes precedence over the snapshot, and `git pull` + a profile restart is then
the update path. Only if you prefer delivering the skills as junctions under `<agentsHome>/skills`
do you need `node scripts/link-superpowers-skills.mjs` — and in that case set
`skillProvider: false`, or the same skills appear twice.

`dsh-headless-plus` replaces the stock headless app, so its bundle disables the two stock rows
for you — it needs a profile built on `@deepseek-ai/dsh-base` + `@deepseek-ai/dsh-headless`.

## 5. Optional: link for live editing

**Installing is done — the plugins work at this point.** A plain install resolves the harness
packages through the profile, so you can skip straight to step 6. This step is for editing
*this repo* and seeing the change without reinstalling, plus it's what makes this repo's own
`pnpm run test` and `pnpm run typecheck` resolve.

**Most of the time you do not run anything here.** `pnpm install` at the root ends in a
`postinstall` that runs `scripts/dev-link.mjs`, which does this for you on the platform you
are on. Run it by hand only to re-link without installing, or to pass targets:

```bash
node scripts/dev-link.mjs       # what postinstall runs: junctions on Windows, symlinks elsewhere
node scripts/anchor.mjs         # the anchoring half on its own, any platform
```

Two jobs, and **both are undone by any `pnpm install`** — which is exactly why the postinstall
exists, so the rule is enforced mechanically rather than from memory:

- **Profile links.** Points each profile's installed plugin at this repo so a rebuild
  self-deploys; pnpm otherwise materialises `file:` deps as copies frozen at install time.
- **Dependency anchoring.** Points each package's `node_modules/@deepseek-ai/*` at your
  global `dsh` install. Once a plugin is linked it resolves through its **real** path, so
  Node looks for dependencies here rather than in the profile — without anchoring a
  *linked* plugin dies at boot with `ERR_MODULE_NOT_FOUND`. `node scripts/anchor.mjs` does
  this half alone on any platform (`-IdentityOnly` on the PowerShell script); the shell
  script's `--no-anchor` is the inverse — link the profiles, skip the anchoring.

It only touches plugins a profile actually declares, follows the package name (so unscoped
packages work), and prints what it skipped. It is deliberately **non-fatal**: a machine with
no dsh installed, or without one of the profiles, gets a warning rather than a failed install
— so check its output rather than assuming it ran. `node scripts/verify.mjs` is the gate that
catches a genuinely unwired workspace.

`dev-link.mjs` dispatches by platform — `scripts/dev-link.ps1` (junctions) on Windows,
`scripts/dev-link.sh` (symlinks) on macOS and Linux — and either can be run directly:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\dev-link.ps1 -Profiles web -DesktopProfiles web
```

```bash
scripts/dev-link.sh --profiles web --desktop-profiles web
```

**Both default to a profile named `web` on both surfaces**, which is why the postinstall
usually needs no configuration. If your profiles are named something else, put them in a
`.dev-link.json` at the repo root — it is gitignored, so per-machine profile names stay out
of the shared manifest:

```json
{ "profiles": "web,mission-control", "desktopProfiles": "web" }
```

`plugins` is accepted too, to link just one package. An absent file means the underlying
script's own defaults.

### Adding a plugin to a profile that is already linked

Linking follows the profile's manifest, so a plugin added to this repo **after** the profile was
set up is not picked up by re-running `dev-link` alone. It is skipped, by design and out loud:

```
--    dsh-headless-plus not a dependency of web - left alone
```

Junctioning a package a profile never declared would leave a module its own manifest does not
mention, which the next install removes again. So install it into the profile first (step 3, and
mind the absolute-path rule there), then link:

```bash
dsh plugin --profile web add "file:C:/absolute/path/to/dsh-plugins/plugins/dsh-hooks"
node scripts/dev-link.mjs
```

Do the same for the desktop's profile — including its `ERR_PNPM_UNEXPECTED_STORE` fallback in
step 3, where you add the `dependencies` line and the `dsh.profile.bundles` entry by hand. That
path needs no pnpm at all, so it is also the safe one while the desktop is running.

One asymmetry worth knowing: pnpm records a directory argument as `link:` rather than `file:`,
so newer entries in a profile look different from older ones. `link:` is the **stronger** of the
two — a `file:` dep is re-materialised as a frozen copy by every install, which is the whole
reason `dev-link` exists, while a `link:` stays a symlink to the source. Both work, and
`dev-link` matches on dependency **names**, so a profile mixing the two is managed identically.

Confirm the result rather than assuming it, because the failure is silent — a declared but
unlinked plugin serves a frozen copy, and edits simply never appear however often you rebuild:

```bash
node scripts/verify.mjs        # want: "N profile install(s) track this repo, 0 frozen"
```

`0 frozen` is the number that matters.

A newly added plugin needs a **profile restart** before it exists at all; a browser refresh only
picks up client-half edits to plugins the harness has already mounted.

## 6. Verify

```bash
node scripts/verify.mjs                     # static checks, no server needed
dsh --profile web --port 38111 --no-open    # then, in another shell:
node scripts/verify.mjs --port=38111        # adds the live /api probes
```

Cross-platform, exits non-zero on failure. It reports the dsh version on each surface, then for every package resolves each `@deepseek-ai` specifier its **built** output imports and asserts it lands in the dsh CLI's own copy (never a `.pnpm` store path), checks the other runtime dependencies resolve, imports each host entry point, and confirms each client bundle still carries its `window.__ModuleLoader__.load` wrapper. With `--port` it POSTs each host endpoint and requires `200` with `"ok":true`.

`404` on a probe means the package's `./typert` export wasn't registered — see the plugin's `AGENTS.md`. Then open the UI and confirm the tabs render; `Promise.allSettled` in the client swallows failures, so a tab can render while every call fails.

**Run this after upgrading dsh.** A harness upgrade doesn't break `pnpm test` — that only proves this repo is self-consistent. What it breaks is resolution and the wire contract, which is what this checks.

When something is wrong at the harness level rather than the plugin level — a session that won't load, a workspace showing no history, a hand-edited registry that reverts — see [TROUBLESHOOTING.md](../TROUBLESHOOTING.md). Most of those failures are silent.
