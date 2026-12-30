#!/usr/bin/env node
/**
 * Real-app check.
 *
 * The unit and integration suites run against temporary DSH_HOMEs, so they
 * prove the logic is correct. They do not prove that the *shipped package*
 * loads inside a running Harness: a wrong `engines.dsh` range, a bundle that
 * throws on import, or a missing file in the `files` allowlist all leave every
 * test green while the plugin never runs for a user.
 *
 * This script starts `dsh web` with the plugin installed in an isolated
 * DSH_HOME, waits for the app to report its URL, then calls the plugin's own
 * `list` route through the authenticated channel. A response means the host
 * half loaded, registered its routes, and executed a handler.
 *
 * Installs the packed tarball in a fresh temporary home and exercises Undo
 * and Restore on a synthetic session through Chromium.
 */

import { simulateInterruptedMove } from './interrupted-move.mjs'
import { seedWorkspace, verifyUI } from './harness-ui.mjs'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createRequire } from 'node:module'

const API_PREFIX = '/api/dsh-session-delete-trash'
const BOOT_TIMEOUT_MS = 120_000
const PORT = 45977

/**
 * Patterns in the app log that mean the plugin itself failed to load. These
 * are matched because DSH can exit 0 having simply skipped a bad plugin.
 */
const FATAL_PATTERNS = [
  /incompatible-version/i,
  /cannot find (module|package)/i,
  /failed to (load|import|resolve)/i,
  /syntaxerror/i,
]

function log(message) {
  process.stdout.write(`[real-app] ${message}\n`)
}

/**
 * Resolve the `dsh` CLI to a JavaScript entry point.
 *
 * Spawning a bare `dsh` does not work everywhere: a global npm install creates
 * a `.cmd` shim on Windows, which `spawn` cannot execute without a shell, and a
 * shell would then mangle the arguments. Resolving the package's own `bin`
 * target and running it with the current Node is the same call on every
 * platform.
 *
 * DSH is normally installed globally, and `createRequire` only walks the
 * node_modules chain upward from this script, so the global root is added
 * explicitly. A local install is preferred when both exist, because that is
 * what a contributor testing against a checkout would expect.
 */
let resolvedDshEntry
function resolveDshEntry() {
  if (resolvedDshEntry) return resolvedDshEntry
  const attempts = [createRequire(import.meta.url)]

  const globalRoot = runNpm(['root', '-g'])
  if (globalRoot) {
    attempts.push(createRequire(join(globalRoot, 'noop.js')))
  }

  const errors = []
  for (const require of attempts) {
    try {
      const manifestPath = require.resolve('@deepseek-ai/dsh/package.json')
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
      const expected = process.env.SDT_EXPECT_HARNESS_VERSION
      if (expected && manifest.version !== expected) {
        throw new Error(`Expected Harness ${expected}, resolved ${manifest.version} at ${manifestPath}`)
      }
      const bin = typeof manifest.bin === 'string' ? manifest.bin : manifest.bin?.dsh
      if (!bin) throw new Error('@deepseek-ai/dsh does not declare a "dsh" bin')
      resolvedDshEntry = join(dirname(manifestPath), bin)
      log(`Harness ${manifest.version}: ${resolvedDshEntry}`)
      return resolvedDshEntry
    } catch (error) {
      errors.push(error.message.split('\n')[0])
    }
  }

  throw new Error(`not found locally or in ${globalRoot ?? 'the global root'}: ${errors.join('; ')}`)
}

/**
 * Locate npm's own CLI script, which can be run with the current Node and so
 * needs no shell on any platform. `npm_execpath` is set only inside an npm
 * script, so it is not enough on its own: CI runs this file with plain `node`.
 */
function npmCliPath() {
  if (process.env.npm_execpath) return process.env.npm_execpath

  // npm ships inside the Node installation. On Windows that is
  // `<nodejs>/node_modules/npm`; on POSIX `<prefix>/lib/node_modules/npm`.
  // Both layouts are tried from the directory holding the binary and from its
  // parent, so this does not depend on where the distribution puts things.
  const bin = dirname(process.execPath)
  const candidates = [bin, dirname(bin)].flatMap(prefix => [
    join(prefix, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    join(prefix, 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ])
  return candidates.find(candidate => existsSync(candidate))
}

/** Run a short npm command and return its trimmed stdout, or null. */
function runNpm(args) {
  try {
    const cli = npmCliPath()
    // Falling back to the `npm` shim needs a shell on Windows, but that path is
    // only reached on an unusual install layout.
    const result = cli
      ? spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' })
      : spawnSync('npm', args, { encoding: 'utf8', shell: process.platform === 'win32' })
    if (result.status !== 0) return null
    return result.stdout.trim() || null
  } catch {
    return null
  }
}

function fail(message, output) {
  throw new Error([message, output].filter(Boolean).join('\n').replace(/token=[\w-]+/g, 'token=***'))
}

/**
 * Start `dsh web` and resolve once it prints a tokenised URL.
 * @param {string} home - isolated `$DSH_HOME`.
 */
async function bootDsh(home) {
  let entry
  try {
    entry = resolveDshEntry()
  } catch (error) {
    fail(`cannot locate the dsh CLI: ${error.message}`)
  }

  const child = spawn(
    process.execPath,
    [entry, '--profile', 'web', '--no-open', '--port', String(PORT)],
    {
      env: { ...process.env, DSH_HOME: home },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  )

  let output = ''
  const collect = chunk => {
    output += chunk.toString()
  }
  child.stdout.on('data', collect)
  child.stderr.on('data', collect)

  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`dsh web did not print a URL within ${BOOT_TIMEOUT_MS} ms`))
    }, BOOT_TIMEOUT_MS)

    // The CLI prints a tokenised loopback URL once the server is listening.
    const check = () => {
      const found = output.match(/http:\/\/127\.0\.0\.1:\d+\/\?token=[A-Za-z0-9_-]+/)
      if (!found) return
      clearTimeout(timer)
      resolve(found[0])
    }

    child.stdout.on('data', check)
    child.stderr.on('data', check)
    child.on('error', error => {
      clearTimeout(timer)
      reject(error)
    })
    child.on('exit', code => {
      clearTimeout(timer)
      reject(new Error(`dsh web exited with code ${code} before printing a URL`))
    })
  }).catch(error => {
    child.kill('SIGKILL')
    fail(error.message, output)
  })

  return { url, child, getOutput: () => output }
}

/**
 * Exchange the launch token for a session cookie.
 *
 * The token in the printed URL is only accepted on `GET /`; the host rejects
 * it on any other path. That request mints a `Set-Cookie`, and the cookie is
 * what authorizes the plugin's API routes afterwards. A browser does this
 * implicitly by visiting the URL, so the check has to do it explicitly.
 *
 * @param {string} baseUrl - tokenised app URL.
 * @returns {Promise<string>} the `name=value` pair to send back.
 */
async function exchangeToken(baseUrl) {
  const response = await fetch(baseUrl, { redirect: 'manual' })

  // 303 means a valid session cookie was already presented, so the token was
  // not re-minted and the cookie from this response is the one to keep using.
  const accepted = response.ok || response.status === 303
  if (!accepted) {
    fail(`token exchange failed: GET / returned ${response.status}`)
  }

  const cookies = response.headers.getSetCookie?.() ?? []
  const session = cookies.map(cookie => cookie.split(';')[0]).find(Boolean)
  if (!session) {
    fail(
      `token exchange returned ${response.status} with no session cookie; ` +
        'cannot authenticate the API call',
    )
  }
  return session
}

/**
 * Call a plugin route the way the client half does: POST through the
 * authenticated Connection channel, carrying the session cookie.
 *
 * @param {string} baseUrl - tokenised app URL.
 * @param {string} cookie - session cookie from {@link exchangeToken}.
 * @param {string} name - handler name, e.g. `list`.
 * @param {object} [body] - JSON body; `list` takes none.
 */
async function callRoute(baseUrl, cookie, name, body) {
  const base = new URL(baseUrl)
  const target = new URL(`${API_PREFIX}/${name}`, base.origin)

  const response = await fetch(target, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
      cookie,
    },
    body: JSON.stringify(body ?? {}),
  })
  return { status: response.status, body: await response.text() }
}

async function main() {
  resolveDshEntry()
  const home = await mkdtemp(join(tmpdir(), 'dsh-sdt-ci-'))
  let child
  let getOutput = () => ''
  async function stop() {
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = new Promise(resolve => child.once('exit', resolve))
      child.kill('SIGKILL')
      await exited
    }
  }
  async function restart(interruptedMove) {
    await stop()
    if (interruptedMove) {
      await simulateInterruptedMove(home, interruptedMove)
    }
    const next = await bootDsh(home)
    child = next.child
    getOutput = next.getOutput
    return next.url
  }
  try {
    const env = { ...process.env, DSH_HOME: home }
    const archive = execFileSync(process.execPath, [npmCliPath(), 'pack', '--silent', '--pack-destination', home],
      { encoding: 'utf8', env }).trim()
    execFileSync('tar', ['-xzf', join(home, archive), '-C', home])
    execFileSync(process.execPath, [resolveDshEntry(), 'plugin', '--profile', 'web', 'add', join(home, 'package')],
      { env, stdio: 'inherit' })
    const sample = await seedWorkspace(home)
    const booted = await bootDsh(home)
    child = booted.child
    getOutput = booted.getOutput
    log(`app is up at ${booted.url.replace(/token=[^&]+/, 'token=***')}`)

    // 1. The plugin must not have reported a load failure.
    const output = getOutput()
    const fatal = FATAL_PATTERNS.find(pattern => pattern.test(output))
    if (fatal) fail(`plugin failed to load (log matched ${fatal})`, output)
    log('no plugin load errors in the app log')

    // 2. Authenticate the way a browser does before touching any API route.
    const cookie = await exchangeToken(booted.url)
    log('exchanged the launch token for a session cookie')

    // 3. The plugin's own `list` route must answer. Routes are POST-only and
    //    registered on the authenticated fetch channel, so this is the exact
    //    call the client half makes. A 404 means the host half never mounted.
    const result = await callRoute(booted.url, cookie, 'list')
    if (result.status === 404) {
      fail(
        `plugin routes are not mounted: POST ${API_PREFIX}/list returned 404. ` +
          'The host half did not register.',
        getOutput(),
      )
    }
    log(`POST ${API_PREFIX}/list -> ${result.status}`)

    // 3. The handler must return its JSON envelope. This distinguishes "a
    //    handler ran" from "some router answered".
    let parsed
    try {
      parsed = JSON.parse(result.body)
    } catch {
      fail(`POST ${API_PREFIX}/list did not return JSON: ${result.body.slice(0, 400)}`, getOutput())
    }
    if (typeof parsed !== 'object' || parsed === null) {
      fail(`unexpected list payload: ${JSON.stringify(parsed).slice(0, 400)}`, getOutput())
    }
    // A fresh DSH_HOME has an empty trash, so the listing must be empty and
    // well-formed rather than merely present.
    const entries = parsed.entries ?? parsed.items
    if (result.status !== 200 || !parsed.ok || !Array.isArray(entries) || entries.length !== 0) {
      fail(`trash listing is not an array: ${JSON.stringify(parsed).slice(0, 400)}`, getOutput())
    }
    log(`list handler returned JSON (entries: ${Array.isArray(entries) ? entries.length : 'n/a'})`)

    // 4. The manifest must still declare what makes the client half load.
    const pkg = JSON.parse(await readFile(join(process.cwd(), 'package.json'), 'utf8'))
    if (!pkg.dsh?.client?.platform) {
      fail('package.json is missing dsh.client.platform, so the client half would not load')
    }
    log(`manifest declares client platform "${pkg.dsh.client.platform}"`)

    await verifyUI(booted.url, sample, restart)
    log('PASS')
  } finally {
    await stop()
    await rm(home, { recursive: true, force: true, maxRetries: 5 })
  }
}

main().catch(error => {
  console.error(String(error?.stack || error).replace(/token=[\w-]+/g, 'token=***'))
  process.exitCode = 1
})
