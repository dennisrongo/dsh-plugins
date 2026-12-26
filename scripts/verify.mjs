#!/usr/bin/env node
/**
 * Verify these plugins against the dsh you actually have installed.
 *
 * Written for the question "I upgraded dsh — is anything broken?", which is not
 * answered by `pnpm test`: those tests only prove this repo's lib/ is
 * self-consistent. What breaks on a harness upgrade is resolution and the wire
 * contract, so this checks both.
 *
 * Static checks (no server needed):
 *   1. Reports the dsh version(s) found, CLI and DSH Desktop bundle.
 *   2. For every package, resolves each @deepseek-ai specifier its BUILT lib
 *      actually imports and asserts it lands in the dsh CLI's own copy — never a
 *      .pnpm store path. A second physical copy of dsh-typert-protocol means
 *      @Remote markers are written into a WeakMap the harness's registry cannot
 *      read.
 *   3. Asserts every non-@deepseek-ai runtime dependency resolves too, which is
 *      what an undeclared import or a pruned node_modules breaks.
 *   4. Imports each entry point, which is the failure a consumer actually hits.
 *      For a package with a `./typert` host export, also runs BOTH installed
 *      harnesses' real `validateTypertManifest` over the built manifest and
 *      asserts every strict codec carries BOTH era's members — `schema` (dsh
 *      ≤0.1.5 validates a zod v4 instance and parses through it) and a
 *      `create()` factory (0.1.7+ requires one and parses
 *      `codec.create().parse(...)`) — the DSH Desktop 0.10.0 break.
 *   5. Reports which profile installs actually track this repo. A profile holding
 *      a frozen copy silently serves stale bytes after every rebuild — no error,
 *      which is why it needs reporting rather than discovering.
 *
 * Live checks (with --port):
 *   6. POSTs each host plugin's endpoint and requires a 200 with ok:true.
 *      A 404 means the ./typert export was not registered. dsh 0.1.5+ gates
 *      /api behind the launch token, so pass --token=<t> from the server's
 *      launch URL; it is exchanged for the session cookie the browser uses.
 *
 * Usage:
 *   node scripts/verify.mjs
 *   node scripts/verify.mjs --port=38111 --workspace=<id>
 *   node scripts/verify.mjs --port=38111        # picks a workspace id for you
 *
 * Exits non-zero on the first category that fails, so it works in CI.
 */
import { createRequire } from 'node:module'
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { readVersion, resolveDesktopDsh, resolveDsh } from './host-deps.mjs'

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)))
const pluginRoot = join(repoRoot, 'plugins')

const arg = (n) => {
  const hit = process.argv.slice(2).find((a) => a.startsWith(`--${n}=`))
  return hit ? hit.slice(n.length + 3) : undefined
}
const port = arg('port')
const token = arg('token')
let workspaceId = arg('workspace')

/** Windows paths arrive with either separator and inconsistent case. */
const norm = (p) => p.replace(/\\/g, '/').toLowerCase()

let failures = 0
const fail = (msg) => { failures++; console.log(`  FAIL  ${msg}`) }
const ok = (msg) => console.log(`  ok    ${msg}`)

// --- 1. which harness are we verifying against? -----------------------------
console.log('=== harness ===')
const cli = resolveDsh(process.env.DSH_HOST_DEPS)
console.log(`  dsh CLI              ${cli ? cli.version ?? '(version unreadable)' : 'not found'}`)
if (cli) console.log(`  at                   ${cli.dshRoot}`)
const desktopRoot = resolveDesktopDsh()
const desktopVersion = desktopRoot ? readVersion(desktopRoot) : null
console.log(`  DSH Desktop bundle   ${desktopVersion ?? (process.platform === 'win32' ? 'not installed' : 'n/a on this platform')}`)
if (cli && desktopVersion && cli.version !== desktopVersion) {
  console.log('  note  the two surfaces run different dsh versions — verify both, and expect')
  console.log('        module identity to matter more than usual.')
}
if (!cli) {
  console.log('  FAIL  no dsh install found; nothing can be anchored against it')
  console.log('        install it (npm i -g @deepseek-ai/dsh) or set DSH_HOST_DEPS')
  process.exit(1)
}
const hostDeps = norm(cli.hostDeps)

// dsh-typert-loader from each installed surface. Both eras export
// validateTypertManifest; running the REAL validators (not a reimplementation)
// is what catches a contract change the moment either surface upgrades — which
// is exactly when this script gets run. The CLI's loader lives inside its own
// hostDeps tree; the Desktop's sits beside the bundled dsh package.
const typertValidators = []
for (const [label, version, aiDir] of [
  ['dsh CLI', cli.version, cli.hostDeps],
  ['DSH Desktop', desktopVersion, desktopRoot ? dirname(desktopRoot) : null],
]) {
  if (!aiDir) continue
  const loaderPath = join(aiDir, 'dsh-typert-loader', 'lib', 'index.js')
  if (!existsSync(loaderPath)) continue
  try {
    const mod = await import(pathToFileURL(loaderPath).href)
    if (typeof mod.validateTypertManifest === 'function') {
      typertValidators.push({ label: `${label} ${version ?? '(unversioned)'}`, validate: mod.validateTypertManifest })
    }
  } catch { /* an unloadable loader must not take down the static checks */ }
}

// --- 2-4. per package -------------------------------------------------------
const packages = readdirSync(pluginRoot, { withFileTypes: true })
  .filter((e) => e.isDirectory())
  .map((e) => e.name)
  .sort()

/**
 * Dual-era strict-codec check, born of the DSH Desktop 0.10.0 (dsh
 * 0.1.7-rc.2) break: its typert-loader demands a `create()` factory on every
 * codec and its gateway parses `codec.create().parse(...)`, while dsh ≤0.1.5
 * validates `schema` as a zod v4 instance and parses `codec.schema.parse(...)`.
 * A hand-written manifest must satisfy both installed surfaces at once, so
 * assert both members on every codec and run each installed harness's own
 * `validateTypertManifest` over the whole manifest.
 */
function checkTypert(pkgName, entry, typert) {
  for (const { label, validate } of typertValidators) {
    try { validate(pkgName, typert) }
    catch (e) { fail(`${entry}: ${label} validator rejects the manifest: ${String(e.message).split('\n')[0]}`) }
  }
  if (!typertValidators.length) {
    console.log('  note  no installed typert-loader found — codec members checked inline only')
  }
  const codecs = []
  for (const inv of typert.invocations ?? []) {
    for (const p of inv.parameters ?? []) codecs.push([`${inv.id} parameter ${p.wire}`, p.codec])
    if (inv.result) codecs.push([`${inv.id} result`, inv.result])
    if (inv.invocation?.kind === 'context' && inv.invocation.codec) {
      codecs.push([`${inv.id} context`, inv.invocation.codec])
    }
  }
  let bad = 0
  for (const [label, codec] of codecs) {
    const oldEra = codec.mode === 'strict'
      && typeof codec.typeSymbol === 'string' && codec.typeSymbol.length > 0
      && typeof codec.schema === 'object' && codec.schema !== null
      && '_zod' in codec.schema && typeof codec.schema.parse === 'function'
    const newEra = typeof codec.create === 'function'
      && typeof codec.create().parse === 'function'
    if (!oldEra) { fail(`${entry}: ${label} lacks a zod v4 schema — dsh ≤0.1.5 will reject it`); bad++ }
    if (!newEra) { fail(`${entry}: ${label} lacks a create() factory — dsh 0.1.7+ will reject it`); bad++ }
  }
  if (!bad) ok(`${entry}: ${codecs.length} codecs carry schema + create() for both eras`)
}

for (const name of packages) {
  const dir = join(pluginRoot, name)
  const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  console.log(`\n=== ${manifest.name} ===`)

  const libDir = join(dir, 'lib')
  if (!existsSync(libDir)) { fail(`${name}: no lib/ — run \`pnpm run build\``); continue }

  // Entry points from the exports map, falling back to main.
  const entries = new Set()
  for (const v of Object.values(manifest.exports ?? {})) {
    const target = typeof v === 'string' ? v : (v?.default ?? null)
    if (typeof target === 'string' && target.endsWith('.js')) entries.add(target)
  }
  if (!entries.size && manifest.main) entries.add(manifest.main)

  const req = createRequire(join(libDir, 'index.js'))

  // 2. every @deepseek-ai specifier the built output imports must land in the
  //    CLI's own copy.
  const specs = new Set()
  for (const f of readdirSync(libDir).filter((f) => /\.(js|mjs)$/.test(f) && !f.includes('.test.'))) {
    const src = readFileSync(join(libDir, f), 'utf8')
    for (const m of src.matchAll(/(?:from|import)\s*\(?\s*["'](@deepseek-ai\/[^"']+)["']/g)) specs.add(m[1])
  }
  if (!specs.size) ok('imports no @deepseek-ai packages (nothing to anchor)')
  for (const spec of [...specs].sort()) {
    let resolved
    try { resolved = req.resolve(spec) }
    catch (e) { fail(`${spec} does not resolve (${e.code}) — run \`node scripts/anchor.mjs\``); continue }
    if (norm(resolved).startsWith(hostDeps)) ok(`${spec} → dsh CLI copy`)
    else if (norm(resolved).includes('.pnpm')) fail(`${spec} → .pnpm store copy, NOT the dsh CLI: ${resolved}`)
    else fail(`${spec} → unexpected location: ${resolved}`)
  }

  // 3. declared runtime deps must resolve from this package.
  //    A data-only package (no `main`, no `exports`) has no importable entry, so a
  //    bare specifier is unresolvable by design — @dennisrongo/skills ships skill
  //    bundles, not modules. Fall back to its manifest subpath, which is what a
  //    consumer of such a package actually resolves.
  for (const dep of Object.keys(manifest.dependencies ?? {})) {
    try { req.resolve(dep); ok(`dependency ${dep} resolves`); continue }
    catch (e) {
      try {
        req.resolve(`${dep}/package.json`)
        ok(`dependency ${dep} resolves (data-only package, via package.json)`)
      } catch {
        fail(`dependency ${dep} does not resolve (${e.code}) — run \`pnpm install\` at the repo root`)
      }
    }
  }

  // 4. entry points. Host halves must import under Node. Client halves must NOT
  //    be imported — they are browser bundles wrapped in the host loader's
  //    `window.__ModuleLoader__.load({ id, factory })` convention, so importing
  //    one in Node fails with "window is not defined" by design. Check the
  //    wrapper is intact instead, which is what the loader actually requires.
  for (const entry of [...entries].sort()) {
    const abs = resolve(dir, entry)
    if (!existsSync(abs)) { fail(`entry ${entry} missing on disk`); continue }
    const src = readFileSync(abs, 'utf8')
    if (src.includes('__ModuleLoader__')) {
      const id = src.match(/id:\s*"([^"]+)"/)?.[1]
      if (!/window\.__ModuleLoader__\.load\(/.test(src)) fail(`${entry} is a client bundle but has no __ModuleLoader__.load wrapper`)
      else if (id !== manifest.name) fail(`${entry} declares loader id ${JSON.stringify(id)}, expected ${JSON.stringify(manifest.name)}`)
      else ok(`${entry} client bundle well-formed (id ${id}, ${src.length} bytes)`)
      continue
    }
    try {
      const mod = await import(pathToFileURL(abs).href)
      ok(`imports ${entry}`)
      if (mod.TYPERT) checkTypert(manifest.name, entry, mod.TYPERT)
    }
    catch (e) { fail(`${entry} throws on import: ${e.code ?? ''} ${String(e.message).split('\n')[0]}`) }
  }
}

// --- 5. do edits here actually reach the profiles? --------------------------
//
// A profile serves whatever its node_modules entry points at. Junctioned at this
// repo, a rebuild self-deploys and a browser refresh picks it up. Materialised as
// a real directory, the profile is FROZEN at install time and silently keeps
// serving stale bytes — no error anywhere, which is the whole problem. DSH
// Desktop's profile-repair install turns junctions back into copies, so this
// drifts on its own.
//
// Reported, never fatal: a profile that installed from npm is *meant* to hold a
// copy. It is only a defect if you expect your edits to show up there.
console.log('\n=== profile deployment ===')
const profileRoots = [
  join(homedir(), '.dsh', 'profiles'),
  join(process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming'), 'dsh-desktop', 'harness', 'profiles'),
]
const repoPackages = new Map()
for (const name of packages) {
  try {
    const m = JSON.parse(readFileSync(join(pluginRoot, name, 'package.json'), 'utf8'))
    repoPackages.set(m.name, join(pluginRoot, name))
  } catch { /* skip */ }
}

let live = 0, frozen = 0, foreign = 0
for (const root of profileRoots) {
  if (!existsSync(root)) continue
  for (const profile of readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory())) {
    const scope = join(root, profile.name, 'node_modules', '@dennisrongo')
    if (!existsSync(scope)) continue
    for (const entry of readdirSync(scope)) {
      const installed = join(scope, entry)
      let real
      try { real = realpathSync(installed) } catch { continue }
      const pkgName = `@dennisrongo/${entry}`
      const expected = repoPackages.get(pkgName)
      if (!expected) { foreign++; continue }   // not one of ours; leave it alone
      if (norm(real) === norm(expected)) { live++; continue }
      frozen++
      console.log(`  note  ${profile.name}/${entry} is a frozen copy — edits here will NOT reach it`)
      console.log(`        run scripts/dev-link.ps1 to junction it at this repo`)
    }
  }
}
console.log(`  ${live} profile install(s) track this repo, ${frozen} frozen${foreign ? `, ${foreign} not from this repo` : ''}`)

// --- 6. live wire probes ----------------------------------------------------
// One workspace-addressed method per host service. The point of a probe is to
// prove the package's './typert' export registered — without it the service
// still constructs and only the /api call 404s — so any method reachable with
// a bare { workspaceId } will do. Mission Control stores global state.
const PROBES = [
  'dshTodo/list',
  'dshGit/status',
  'dshHooks/describe',
  'dshMissionControl/load',
  'dshPlans/list',
  'dshMemory/inspect',
]

if (port) {
  console.log(`\n=== wire probes against 127.0.0.1:${port} ===`)
  // dsh 0.1.5+ gates /api behind the launch token: a root ?token= request mints
  // a persistent signed cookie (dsh-client-connection), and the probes ride
  // that cookie. Older harnesses ignore both, so they need no --token.
  let cookie = null
  if (token) {
    try {
      // The token URL answers 302 + Set-Cookie; fetch would follow the
      // redirect WITHOUT persisting that cookie and land on a 401, so read
      // the cookie off the redirect response itself.
      const r = await fetch(`http://127.0.0.1:${port}/?token=${token}`, { redirect: 'manual' })
      const set = r.headers.get('set-cookie')
      if (set) { cookie = set.split(';')[0]; ok('authenticated against the launch token') }
      else fail(`--token did not mint a session cookie (index → HTTP ${r.status}); copy the token from the server's launch URL`)
    } catch (e) { fail(`token mint failed: ${e.message}`) }
  }
  const headers = { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }
  if (!workspaceId) {
    // Any registered workspace will do; the probe only needs a real id.
    try {
      const home = process.env.DSH_HOME || join(homedir(), '.dsh')
      const reg = JSON.parse(readFileSync(join(home, 'storages', 'workspace.json'), 'utf8'))
      workspaceId = Object.keys(reg.tables?.workspaces ?? {})[0]
      if (workspaceId) console.log(`  using workspace ${workspaceId}`)
    } catch { /* fall through */ }
  }
  if (!workspaceId) {
    fail('no workspace id — pass --workspace=<id>')
  } else {
    for (const method of PROBES) {
      const body = {
        type: 'client-request', rpcId: 'verify', method,
        payload: { args: { request: method === 'dshMissionControl/load' ? {} : { workspaceId } } },
      }
      try {
        const r = await fetch(`http://127.0.0.1:${port}/api/${method}`, {
          method: 'POST', headers, body: JSON.stringify(body),
        })
        const text = await r.text()
        if (r.status === 401) fail(`${method} → 401: the harness gates /api — re-run with --token=<token from the launch URL>`)
        else if (r.status === 404) fail(`${method} → 404: the ./typert export is not registered (restart the profile)`)
        else if (r.status !== 200) fail(`${method} → HTTP ${r.status}`)
        else if (!/"ok":\s*true/.test(text)) fail(`${method} → 200 but not ok:true: ${text.slice(0, 120)}`)
        else ok(`${method} → 200 ok:true`)
      } catch (e) { fail(`${method} unreachable: ${e.message}`) }
    }
    // The browser bundles are NOT fetched anymore: dsh-client-modules serves
    // /plugins/<id>/client.js only under a revision (?rev=…, composed from
    // window.__DSH_BOOT__), so a bare fetch 404s by design on 0.1.5+ — a 404
    // here never meant the bundle was missing, it meant the URL was bare.
    console.log('  note  client bundles not fetched: the /plugins route is revisioned by design;')
    console.log('        the /api probes above are the registration proof')
  }
} else {
  console.log('\n=== wire probes skipped ===')
  console.log('  pass --port=<port> of a running profile to check the /api surface too:')
  console.log('    dsh --profile web --port 38111 --no-open')
  console.log('    node scripts/verify.mjs --port=38111            # 0.1.5- harness')
  console.log('    node scripts/verify.mjs --port=38111 --token=<t> # 0.1.5+ gates /api')
}

console.log('')
if (failures) { console.log(`${failures} check(s) FAILED`); process.exit(1) }
console.log('all checks passed')
