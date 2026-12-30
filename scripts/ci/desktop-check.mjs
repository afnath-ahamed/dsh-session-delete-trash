// Windows-only smoke test for the installed Electron host. Uses generated data
// and isolated Chromium storage. Never selects or closes an existing window.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { seedWorkspace } from './harness-ui.mjs'
import { journalDir, makeCtx, makeService, manifestPath } from '../../tests/helpers.mjs'
import { simulateInterruptedMove } from './interrupted-move.mjs'

assert.equal(process.platform, 'win32', 'Requires a Windows install of DeepSeek Harness')
const app = join(process.env.LOCALAPPDATA, 'Programs', 'DeepSeek Harness')
const exe = join(app, 'DeepSeek Harness.exe')
const cli = join(app, 'resources', 'app.asar', 'dsh', 'node_modules', '@deepseek-ai', 'dsh-desktop-host', 'lib', 'cli.js')
assert.ok(existsSync(exe), 'Install DeepSeek Harness first')
const runtime = JSON.parse(await readFile(join(app, 'resources', 'runtime', 'primary-runtime', 'runtime.json'), 'utf8'))
console.log(`Desktop Harness: ${runtime.desktopVersion}`)
if (process.env.SDT_EXPECT_HARNESS_VERSION) {
  assert.equal(runtime.desktopVersion, process.env.SDT_EXPECT_HARNESS_VERSION, 'Unexpected desktop Harness version')
}
const home = await mkdtemp(join(tmpdir(), 'sdt-native-'))
const env = { ...process.env, DSH_HOME: home, APPDATA: join(home, 'roaming'), LOCALAPPDATA: join(home, 'local') }
const options = { cwd: home, env, windowsHide: true }

async function bootUntil(file) {
  const child = spawn(exe, ['--user-data-dir=' + join(home, 'electron')], { ...options, stdio: 'ignore' })
  await once(child, 'spawn')
  try {
    const deadline = Date.now() + 90000
    while (!existsSync(file)) {
      if (child.exitCode !== null || Date.now() > deadline) throw Error('Desktop did not create ' + file)
      await wait(250)
    }
    await wait(1500)
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit')
      child.kill()
      await exited
    }
  }
}

try {
  const archive = execFileSync(process.execPath, [process.env.npm_execpath, 'pack', '--silent', '--pack-destination', home],
    { encoding: 'utf8' }).trim()
  execFileSync('tar', ['-xzf', join(home, archive), '-C', home])
  await bootUntil(join(home, 'profiles', 'desktop', 'package.json'))
  execFileSync(exe, ['--expose-internals', cli, 'plugin', '--profile', 'desktop', 'add', join(home, 'package')],
    { ...options, env: { ...env, ELECTRON_RUN_AS_NODE: '1' }, stdio: 'inherit' })

  const { sessionId, file, header } = await seedWorkspace(home)
  const original = await readFile(file)
  const session = { snapshot: {
    header, revision: 'rev-1', sizeBytes: original.length,
    location: { kind: 'jsonl', path: file },
  } }
  const { ctx } = makeCtx({ snapshots: [session] })
  const service = makeService(ctx, home)
  await service.init()
  const { operationId } = await service.trashSession({ sessionId })
  service.dispose()
  assert.ok(!existsSync(file))
  await simulateInterruptedMove(home, operationId)
  await bootUntil(join(journalDir(home), operationId + '.rolledback'))
  assert.deepEqual(await readFile(file), original)
  assert.deepEqual(JSON.parse(await readFile(manifestPath(home), 'utf8')).entries, [])
  console.log('PASS: desktop startup recovered the session bytes and cleared its trash entry')
} finally {
  await rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 })
}
