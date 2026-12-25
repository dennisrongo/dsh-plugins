<p align="center">
  <img src="docs/readme/hero.webp" alt="DSH Plugins: source control, tasks and themes inside DeepSeek Harness" width="100%">
</p>

<h1 align="center">DSH Plugins</h1>

<p align="center">
  <b>Eleven plugins that make <a href="https://github.com/deepseek-ai/deepseek-harness">DeepSeek Harness</a> a place you can work in all day.</b><br>
  Source control, tasks, plans, hooks, memory, a view of every agent, and twelve themes.
</p>

<p align="center">
  <a href="https://www.npmjs.com/search?q=%40dennisrongo%2Fdsh"><img alt="On npm" src="https://img.shields.io/badge/npm-%40dennisrongo%2Fdsh--*-CB3837?logo=npm&logoColor=white"></a>
  <a href="./LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2ea043"></a>
  <img alt="Works with DSH Desktop 0.10.0" src="https://img.shields.io/badge/DSH_Desktop-0.10.0-4D6BFE">
  <img alt="Works with the dsh CLI 0.1.5-rc.3" src="https://img.shields.io/badge/dsh_CLI-0.1.5--rc.3-4D6BFE">
</p>

<p align="center">
  <a href="#install-a-plugin">Install</a> ·
  <a href="#plugins">Plugins</a> ·
  <a href="docs/PLUGINS.md">In detail</a> ·
  <a href="docs/COMPATIBILITY.md">Compatibility</a> ·
  <a href="docs/DEVELOPMENT.md">Development</a>
</p>

<br>

<p align="center">
  <img src="docs/readme/demo.webp" alt="Reviewing changes, filing a task and switching themes in DSH Desktop" width="820">
</p>

## What it looks like

<table>
  <tr>
    <td align="center" width="50%"><img src="docs/readme/changes.webp" alt="The Changes tab with staged files and a diff"></td>
    <td align="center" width="50%"><img src="docs/readme/tasks.webp" alt="The task list, with status, priority and release on each task"></td>
  </tr>
  <tr>
    <td align="center"><b>Source control</b> · <a href="plugins/dsh-git"><code>dsh-git</code></a><br><sub>Review, stage, let the model write the message, push</sub></td>
    <td align="center"><b>Tasks</b> · <a href="plugins/dsh-todo"><code>dsh-todo</code></a><br><sub>A backlog for each project that your agent can use too</sub></td>
  </tr>
  <tr>
    <td align="center" width="50%"><img src="docs/readme/themes.webp" alt="The Themes page in Settings with its palettes, accents and sliders"></td>
    <td align="center" width="50%"><img src="docs/readme/tokyo-night.webp" alt="The whole app in the Tokyo Night theme"></td>
  </tr>
  <tr>
    <td align="center"><b>Themes</b> · <a href="plugins/dsh-theme"><code>dsh-theme</code></a><br><sub>Twelve palettes, eight accents, contrast, scale and fonts</sub></td>
    <td align="center"><b>Tokyo Night</b><br><sub>Every theme comes in light and dark</sub></td>
  </tr>
</table>

## Install a plugin

One command installs a plugin and turns it on. Restart the profile afterwards.

```bash
dsh plugin --profile web add @dennisrongo/dsh-git
```

Add several at once if you like:

```bash
dsh plugin --profile web add @dennisrongo/dsh-git @dennisrongo/dsh-todo @dennisrongo/dsh-theme
```

They work the same in the `dsh` command line app and in [DSH Desktop](https://dshdesktop.com/), a community app for Windows and macOS that isn't affiliated with DeepSeek. Each one keeps its own profiles, so install a plugin in the one you use.

`dsh-headless-plus` is for the headless app, so it goes into that profile: `dsh plugin --profile headless add @dennisrongo/dsh-headless-plus`.

<details>
<summary><b>Your profile isn't called <code>web</code> or <code>headless</code>?</b></summary>
<br>

`dsh plugin --profile <name> add ...` creates the profile if it doesn't exist, but only `web` and `headless` get a full template. Any other name starts with `@deepseek-ai/dsh-base` **alone**, which does not provide `workspaceRegistry`, and a UI plugin that needs it then refuses to boot with `1 entry did not activate — pending (waiting for service: workspaceRegistry)`. Use `web` for UI profiles, or add `@deepseek-ai/dsh-web-app` to `dsh.profile.bundles` yourself.

</details>

<details>
<summary><b>Install from GitHub instead of npm</b></summary>
<br>

To follow `main`, or to get a change before it is released:

```bash
dsh plugin --profile web add "github:dennisrongo/dsh-plugins#path:/plugins/dsh-todo"
dsh plugin --profile web add "github:dennisrongo/dsh-plugins#main&path:/plugins/dsh-todo"   # pin a ref
```

Keep the quotes: `#` and `&` mean something to the shell. Every package ships its built `lib/`, so this works even though nothing gets built on your side.

</details>

Upgrading from a version that needed a row in `cordis.patch.yml`? Remove that row: [here is why](docs/INSTALL-FROM-CLONE.md#4-nothing-to-mount--but-read-this-if-youre-upgrading).

## Plugins

| Plugin | What it adds |
| --- | --- |
| [`dsh-git`](plugins/dsh-git) | A source control tab: changes, history, branches, stash and worktrees, with commit messages written by the model |
| [`dsh-todo`](plugins/dsh-todo) | A task list for each project with status, priority, release and sprint, plus a `dsh-todo` command |
| [`dsh-plan-board`](plugins/dsh-plan-board) | Keeps every plan as a Markdown file and opens it beside the chat, where you approve or revise it |
| [`dsh-mission-control`](plugins/dsh-mission-control) | One panel over all your agents: who is running, who is waiting for you, and tokens by model |
| [`dsh-hooks`](plugins/dsh-hooks) | Runs your shell commands at eight points in a session, with the same protocol as Claude Code hooks |
| [`dsh-memory`](plugins/dsh-memory) | `/remember` writes a fact into `AGENTS.md`, and a tab shows which instruction files were really loaded |
| [`dsh-theme`](plugins/dsh-theme) | Twelve themes, eight accents, contrast and size sliders, and three font choices, with a live preview |
| [`dsh-skills`](plugins/dsh-skills) | My [skills library](https://github.com/dennisrongo/claude-skills) as a catalog your agents can use |
| [`dsh-superpowers`](plugins/dsh-superpowers) | The [Superpowers](https://github.com/obra/superpowers) way of working, on from the first message |
| [`dsh-headless-plus`](plugins/dsh-headless-plus) | `--model`, `--resume` and `--continue` for the headless app |
| [`dsh-weather`](plugins/dsh-weather) | A weather bar across the top. No API key |

[The plugins in detail](docs/PLUGINS.md) explains how each one works, its endpoints and what it needs.

## Update to the latest

```bash
dsh plugin --profile web outdated                      # what is out of date?
dsh plugin --profile web update @dennisrongo/dsh-git   # update one or several
```

**Restart the profile afterwards.** A browser refresh shows changes to the interface, but a change on the host side (a new endpoint, for example) answers 404 until the profile restarts.

- `update` stays within the same major version. For a new major, ask for it: `dsh plugin --profile web add @dennisrongo/dsh-git@latest`.
- A version that newly gains a `dsh.bundle` turns itself on. There is no `cordis.patch.yml` to edit.
- Working from a clone? Run `git pull`, then `pnpm install` and `pnpm run build` in the root. The install links your profiles again; check what it prints, because it warns instead of failing ([more on linking](docs/INSTALL-FROM-CLONE.md#5-optional-link-for-live-editing)).

### Updating the skills catalog

The skills come from [`@dennisrongo/skills`](https://www.npmjs.com/package/@dennisrongo/skills), a library that `dsh-skills` depends on. You update it like any other package:

```bash
dsh plugin --profile web update @dennisrongo/skills
```

You will see `declares no dsh.bundle — installed as a plain dependency`. That is expected: only the plugin is a bundle. To try your own edits, point `skillsRoot` at a clone of the library; it picks them up with no reinstall and no restart.

### The `dsh-todo` command

It needs no profile and no running server, so you can use it on its own, in CI or from any agent:

```bash
npx @dennisrongo/dsh-todo list --open     # no install at all
pnpm add -g @dennisrongo/dsh-todo         # then: dsh-todo list --open
```

Inside a profile, the command is already in that profile's `node_modules/.bin`. [Every command and flag](plugins/dsh-todo#cli--for-you-and-for-ai-agents).

## Compatibility

| | Tested with |
| --- | --- |
| **DSH Desktop** | `0.10.0` (dsh `0.1.7-rc.2`) |
| **dsh CLI** | `0.1.5-rc.3` |
| **Windows** | Yes, with both |
| **macOS and Linux** | Not tested yet. The plugins are plain Node, so they should run |

DSH Desktop 0.10.0 needs these versions or newer: `dsh-git` 0.5.1, `dsh-hooks` 0.2.1, `dsh-memory` 0.1.3, `dsh-mission-control` 0.5.2, `dsh-plan-board` 0.3.2 and `dsh-todo` 0.5.3. All of them are on npm.

dsh is a preview that changes quickly, so an upgrade can break a plugin. [What broke, and when](docs/COMPATIBILITY.md) keeps the record. If the harness itself acts up, see [Troubleshooting](TROUBLESHOOTING.md).

## Development

Everything is built on the harness's public seams: no fork, no patched launcher, no copied harness code.

```bash
git clone https://github.com/dennisrongo/dsh-plugins.git
cd dsh-plugins
pnpm install
pnpm run build
```

| Read | For |
| --- | --- |
| [Installing from a clone](docs/INSTALL-FROM-CLONE.md) | Profiles, live editing, and checking a setup |
| [Development](docs/DEVELOPMENT.md) | Tests, project layout, CI and publishing |
| [AGENTS.md](AGENTS.md) | The rules for this repo, and one for each package beside its code |

## License

[MIT](./LICENSE)

---

<p align="center">
  Made by <a href="https://dennisrongo.com">Dennis Rongo</a>, who builds AI coding tools in public on <a href="https://www.youtube.com/@codingmenace">YouTube</a>
</p>
