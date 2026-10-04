#!/usr/bin/env node
/**
 * Deploy this repo's builds into DSH Desktop 0.10.0's plugin "generations".
 *
 * WHY THIS EXISTS
 * ---------------
 * DSH Desktop 0.10.0 stopped loading profile plugins from the profile's
 * node_modules layout: at every app start a repair ENFORCES the plugin set
 * recorded in the profile manifest's `dsh.desktop.generationProjection` and
 * `.generations/desired.json`, re-materialising whatever you point elsewhere.
 * Junctioning the profile entry (dev-link), `dsh plugin add link:…`, and even
 * junctioning inside a generation snapshot are all reverted within one app
 * start. The only thing the repair respects is a generation it can verify:
 * a pnpm install of the plugin recorded in its own lockfile.
 *
 * So this script mints generations the way the app's own installer does —
 * derived from the shape of the existing generations' lockfiles — pointing
 * the `file:` install at this repo's built package, then wires the ids into
 * the projection, desired.json, the manifest deps/overrides, and the
 * node_modules entries. The repair then has nothing to revert: every layer
 * agrees, and the content carries the current build.
 *
 * A minted generation is a COPY, so it does NOT self-deploy — re-run this
 * script (then restart the Desktop) after host-half rebuilds. For the CLI
 * surface, dev-link.ps1 junctions still work as they always did.
 *
 * USAGE
 *   node scripts/desktop-generations.mjs            # all plugins that the
 *                                                   # profile already declares
 *   node scripts/desktop-generations.mjs dsh-todo   # just these
 *
 * Skips plugins whose profile entry is not generation-managed (a link: dep
 * the user installed through the app is already live) and reports without
 * touching anything when no Desktop profile is found. pnpm is invoked through
 * `corepack pnpm@<major from an existing generation>` because the ambient
 * pnpm major may differ from the one the profile's node_modules was built
 * with — the mismatch documented in TROUBLESHOOTING.md.
 */
import { execFileSync } from 'node:child_process'
import {
  copyFileSync, existsSync, mkdirSync, randomUUID,
  readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const pluginRoot = join(repoRoot, 'plugins')

const desktopProfiles = join(
  process.env.APPDATA ?? join(process.env.USERPROFILE ?? '.', 'AppData', 'Roaming'),
  'dsh-desktop', 'harness', 'profiles')

function fail(msg) { console.error(`FATAL ${msg}`); process.exit(1) }

// --- which profile, which plugins -------------------------------------------
const profileArg = process.env.find((a) => a.startsWith('--profile='))
const profileDir = join(desktopProfiles, profileArg?.slice('--profile='.length) ?? 'web')
if (!existsSync(join(profileDir, 'package.json'))) {
  fail(`no Desktop profile at ${profileDir} (pass --profile=<name>)`)
}
// profiles/<name> -> profiles/.generations
const gensRoot = join(dirname(profileDir), '.generations')
if (!existsSync(gensRoot)) fail(`${gensRoot} not found — is this Desktop >= 0.10.0?`)

const wanted = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const manifest = JSON.parse(readFileSync(join(profileDir, 'package.json'), 'utf8'))
const declared = Object.keys(manifest.dependencies ?? {})
  .filter((d) => d.startsWith('@dennisrongo/'))
  .map((d) => readdirSync(pluginRoot).find((f) =>
    JSON.parse(readFileSync(join(pluginRoot, f, 'package.json'), 'utf8')).name === d))
  .filter(Boolean)
  .filter((f) => !wanted.length || wanted.includes(f))

if (!declared.length) fail('no matching @dennisrongo plugins declared by the profile')

// --- pnpm major: read it off an existing generation, never assume ------------
const liveDir = join(gensRoot, 'live')
const existing = readdirSync(liveDir).filter((d) => d.startsWith('dennisrongo+'))
if (!existing.length) fail('no existing generations to derive the pnpm major from')
const modulesYaml = (() => {
  for (const id of existing) {
    try {
      const text = readFileSync(join(liveDir, id, 'node_modules', '.modules.yaml'), 'utf8')
      return text.match(/packageManager:\s*pnpm@([\d.]+)/)?.[1]
    } catch { /* try next */ }
  }
})()
if (!modulesYaml) fail('could not read packageManager from any existing generation')
const npmrcSource = join(liveDir, existing[0], '.npmrc')

// --- mint + wire -------------------------------------------------------------
const results = []
for (const folder of declared) {
  const pkgJson = JSON.parse(readFileSync(join(pluginRoot, folder, 'package.json'), 'utf8'))
  const pkgName = pkgJson.name
  const version = pkgJson.version
  const id = `dennisrongo+${folder}+${version}+${randomUUID().replace(/-/g, '').slice(0, 12)}`
  const genDir = join(liveDir, id)
  mkdirSync(genDir, { recursive: true })
  copyFileSync(npmrcSource, join(genDir, '.npmrc'))
  // The manifest and root lockfile are scaffolding for the install; the app's
  // own generations ship only .npmrc, generation.json and node_modules.
  writeFileSync(join(genDir, 'package.json'), JSON.stringify({
    name: `dsh-generation-${folder}`, private: true,
    dependencies: { [pkgName]: `file:${join(pluginRoot, folder)}` },
  }, null, 2))
  execFileSync('corepack', [`pnpm@${modulesYaml}`, 'install', '--ignore-scripts'], {
    cwd: genDir, stdio: 'pipe', shell: process.platform === 'win32',
  })
  rmSync(join(genDir, 'package.json'))
  rmSync(join(genDir, 'pnpm-lock.yaml'), { force: true })
  writeFileSync(join(genDir, 'generation.json'), JSON.stringify({
    pluginName: pkgName, version, sourceSpec: `link:${join(pluginRoot, folder)}`,
  }, null, 2))

  manifest.dependencies[pkgName] = version
  manifest.pnpm.overrides[pkgName] = `link:../.generations/live/${id}/node_modules/${pkgName}`
  manifest.dsh.desktop.generationProjection.plugins[pkgName] = {
    generationId: id, visibleVersion: version, previousOverride: { present: false },
  }

  const entry = join(profileDir, 'node_modules', pkgName)
  const target = join(liveDir, id, 'node_modules', pkgName)
  if (!existsSync(target)) fail(`generation for ${folder} did not install its package`)
  try { rmSync(entry, { recursive: true, force: true }) } catch { /* replaced below */ }
  symlinkSync(target, entry, 'junction')
  results.push({ folder, version, id })
  console.log(`MINTED ${id}`)
}

writeFileSync(join(profileDir, 'package.json'), JSON.stringify(manifest, null, 2))

// --- desired.json: swap each minted plugin's id for the new one --------------
const desiredPath = join(gensRoot, 'desired.json')
const byFolder = new Map(results.map((r) => [r.folder, r.id]))
writeFileSync(desiredPath, JSON.stringify(
  JSON.parse(readFileSync(desiredPath, 'utf8')).map((id) => {
    const folder = id.split('+')[1]
    return byFolder.get(folder) ?? id
  }), null, 2))

console.log(`\nminted ${results.length} generation(s); restart DSH Desktop to load them.`)
console.log('Re-run this script after host-half rebuilds — a minted generation is a copy.')
