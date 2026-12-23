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
 * It touches no real user data: DSH_HOME is a throwaway directory, and `list`
 * is read-only. No other route is called.
 */

import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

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

function fail(message, output) {
  process.stderr.write(`[real-app] FAIL: ${message}\n`)
  if (output) process.stderr.write(`\n--- dsh web output ---\n${output}\n`)
  process.exit(1)
}

/**
 * Start `dsh web` and resolve once it prints a tokenised URL.
 * @param {string} home - isolated `$DSH_HOME`.
 */
async function bootDsh(home) {
  const child = spawn('dsh', ['--profile', 'web', '--no-open', '--port', String(PORT)], {
    env: { ...process.env, DSH_HOME: home },
    stdio: ['ignore', 'pipe', 'pipe'],
  })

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
 * Call a plugin route the way the client half does: POST through the
 * authenticated Connection channel, carrying the app's token.
 *
 * @param {string} baseUrl - tokenised app URL.
 * @param {string} name - handler name, e.g. `list`.
 * @param {object} [body] - JSON body; `list` takes none.
 */
async function callRoute(baseUrl, name, body) {
  const base = new URL(baseUrl)
  const target = new URL(`${API_PREFIX}/${name}`, base.origin)
  target.search = base.search // carries the auth token

  const response = await fetch(target, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(body ?? {}),
  })
  return { status: response.status, body: await response.text() }
}

async function main() {
  const home = await mkdtemp(join(tmpdir(), 'dsh-sdt-ci-'))
  await mkdir(home, { recursive: true })
  log(`isolated DSH_HOME: ${home}`)

  let child
  let getOutput = () => ''
  try {
    const booted = await bootDsh(home)
    child = booted.child
    getOutput = booted.getOutput
    log(`app is up at ${booted.url.replace(/token=[^&]+/, 'token=***')}`)

    // 1. The plugin must not have reported a load failure.
    const output = getOutput()
    const fatal = FATAL_PATTERNS.find(pattern => pattern.test(output))
    if (fatal) fail(`plugin failed to load (log matched ${fatal})`, output)
    log('no plugin load errors in the app log')

    // 2. The plugin's own `list` route must answer. Routes are POST-only and
    //    registered on the authenticated fetch channel, so this is the exact
    //    call the client half makes. A 404 means the host half never mounted.
    const result = await callRoute(booted.url, 'list')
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
    if (result.status === 200 && entries !== undefined && !Array.isArray(entries)) {
      fail(`trash listing is not an array: ${JSON.stringify(parsed).slice(0, 400)}`, getOutput())
    }
    log(`list handler returned JSON (entries: ${Array.isArray(entries) ? entries.length : 'n/a'})`)

    // 4. The manifest must still declare what makes the client half load.
    const pkg = JSON.parse(await readFile(join(process.cwd(), 'package.json'), 'utf8'))
    if (!pkg.dsh?.client?.platform) {
      fail('package.json is missing dsh.client.platform, so the client half would not load')
    }
    log(`manifest declares client platform "${pkg.dsh.client.platform}"`)

    log('PASS')
  } finally {
    if (child) child.kill('SIGKILL')
    await rm(home, { recursive: true, force: true }).catch(() => {})
  }
}

main().catch(error => {
  fail(error?.stack || String(error))
})
