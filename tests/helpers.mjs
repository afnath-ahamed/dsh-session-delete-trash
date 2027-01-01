/**
 * Test helpers: every test builds its own temporary DSH_HOME and its own
 * fixture sessions. Nothing here reads or writes a real user's data root.
 */

import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { constants, zstdCompressSync } from 'node:zlib'
import {
  PLUGIN_VERSION, createJournalStore, createSessionDeleteService, encodeSegment,
} from '../index.js'

export const silentLogger = { warn() {}, error() {}, info() {} }

export async function makeHome() {
  return mkdtemp(join(tmpdir(), 'dsh-sdt-'))
}

export async function cleanup(home) {
  await rm(home, { recursive: true, force: true, maxRetries: 3 })
}

export function pluginRoot(home) {
  return join(home, 'plugin-data', 'dsh-session-delete-trash')
}

export function journalDir(home) {
  return join(pluginRoot(home), 'journal')
}

export function trashEntriesRoot(home) {
  return join(pluginRoot(home), 'trash', 'entries')
}

export function manifestPath(home) {
  return join(pluginRoot(home), 'trash', 'manifest.json')
}

export function auditPath(home) {
  return join(pluginRoot(home), 'audit', 'audit.jsonl')
}

/**
 * Add one fixture session under `<home>/sessions/<projectKey>/<encodeSegment(id)>`.
 */
export async function addSession({
  home,
  id,
  cwd = 'C:\\proj\\app',
  origin,
  parentSession,
  projectKey = '--C-proj-app--',
  extraFiles = [],
  compressed = false,
}) {
  const dir = join(home, 'sessions', projectKey, encodeSegment(id))
  await mkdir(dir, { recursive: true })
  const logPath = join(dir, compressed ? 'session.v4.jsonl.zstd' : 'session.v4.jsonl')
  const header = {
    type: 'session',
    version: 4,
    id,
    createdAt: 1700000000000,
    cwd,
    isSeeded: false,
    ...(origin === undefined ? {} : { origin }),
    ...(parentSession === undefined ? {} : { parentSession }),
  }
  const body = JSON.stringify({ type: 'assistant/message', seq: 0, time: 1700000000001, data: { hello: 'world' } })
  if (compressed) {
    // DSH's zstd container: one independently decodable, checksummed frame for
    // the header line, followed by a frame for the event batch.
    const options = { params: { [constants.ZSTD_c_checksumFlag]: 1 } }
    await writeFile(logPath, Buffer.concat([
      zstdCompressSync(Buffer.from(`${JSON.stringify(header)}\n`, 'utf8'), options),
      zstdCompressSync(Buffer.from(`${body}\n`, 'utf8'), options),
    ]))
  } else {
    await writeFile(logPath, `${JSON.stringify(header)}\n${body}\n`, 'utf8')
  }
  await writeFile(join(dir, 'session.lock'), '', 'utf8')
  for (const name of extraFiles) {
    await writeFile(join(dir, name), `fixture ${name}`, 'utf8')
  }
  const { type: _type, ...snapshotHeader } = header
  return {
    dir,
    logPath,
    snapshot: {
      header: snapshotHeader,
      revision: 'rev-1',
      sizeBytes: 10,
      location: { kind: 'jsonl', path: logPath },
    },
  }
}

/**
 * Main directory per fake workspace. DSH 0.4 no longer puts `path` on the
 * Workspace entity; the registry's environment store serves it instead, so the
 * fixture keeps the directory outside the entity too.
 */
const workspaceDirectories = new WeakMap()

/** A fake DSH 0.4 workspace entity that records detach/attach calls. */
export function makeWorkspace(id, sessionIds, path = 'C:\\proj\\app', headers = []) {
  const calls = []
  const entity = {
    id,
    defaultEnvironmentId: `env-${id}`,
    title: id,
    sessionIds: [...sessionIds],
    calls,
    async detachSession(sessionId) {
      const index = this.sessionIds.indexOf(sessionId)
      if (index >= 0) this.sessionIds.splice(index, 1)
      calls.push(['detach', sessionId])
    },
    async attachSession(sessionId) {
      if (!this.sessionIds.includes(sessionId)) this.sessionIds.unshift(sessionId)
      calls.push(['attach', sessionId])
    },
    getSessionHeaders() { return headers },
  }
  workspaceDirectories.set(entity, path)
  return entity
}

/**
 * Build a fake Cordis-like context around fixture sessions.
 */
export function makeCtx({ snapshots = [], lives = [], activity = new Map(), workspaces = [] }) {
  const events = []
  const calls = []
  const liveMap = new Map(lives.map(session => [session.id, session]))
  const handles = new Map()
  for (const session of lives) {
    handles.set(session.id, {
      detach() {
        liveMap.delete(session.id)
        calls.push(['detach-live', session.id])
      },
    })
  }
  const writers = new Map()
  const persistence = {
    list: async () => snapshots.map(entry => entry.snapshot),
    stat: async id => snapshots.find(entry => entry.snapshot.header.id === id)?.snapshot,
    tracker: { writers },
    open: async () => ({ close: async () => {} }),
  }
  const sessions = {
    get: id => liveMap.get(id),
    list: () => [...liveMap.values()],
    liveEntryFor: session => handles.get(session.id),
    store: handles,
  }
  const registry = {
    list: () => workspaces,
    get: id => workspaces.find(workspace => workspace.id === id),
    async deleteSession(sessionId) {
      calls.push(['delete-session', sessionId])
      const removed = new Set([sessionId])
      const headers = workspaces.flatMap(workspace => workspace.getSessionHeaders())
      let added = true
      while (added) {
        added = false
        for (const header of headers) {
          if (removed.has(header.id)) continue
          if ((header.origin === 'subagent' || header.origin === 'side') && removed.has(header.parentSession)) {
            removed.add(header.id)
            added = true
          }
        }
      }
      for (const workspace of workspaces) {
        workspace.sessionIds.splice(0, workspace.sessionIds.length, ...workspace.sessionIds.filter(id => !removed.has(id)))
      }
      return [sessionId, ...[...removed].filter(id => id !== sessionId)]
    },
    // DSH's registry returns the workspace already registered at the same
    // directory, otherwise registers a new one there.
    async create(path, title) {
      const existing = workspaces.find(workspace => workspaceDirectories.get(workspace) === path)
      if (existing !== undefined) return existing
      const created = makeWorkspace(`ws-created-${workspaces.length + 1}`, [], path)
      created.title = typeof title === 'string' && title !== '' ? title : path.split(/[\\/]/).filter(Boolean).pop() ?? ''
      workspaces.push(created)
      return created
    },
    environments: {
      mainDirectory(environmentId) {
        const workspace = workspaces.find(entry => entry.defaultEnvironmentId === environmentId)
        const directory = workspace === undefined ? undefined : workspaceDirectories.get(workspace)
        if (directory === undefined) throw new Error(`unknown environment: ${environmentId}`)
        return directory
      },
    },
  }
  const services = { sessionPersistence: persistence, sessions, workspaceRegistry: registry }
  const ctx = {
    get: name => services[name],
    sessionPersistence: persistence,
    sessions,
    workspaceRegistry: registry,
    waterfall: async (type, request, next) => {
      if (type !== 'workspace/session-activity') return next()
      return activity.get(request.sessionId) ?? []
    },
    emit: (event, ...args) => events.push([event, ...args]),
    logger: silentLogger,
  }
  return { ctx, events, calls, persistence, sessions, writers, liveMap, handles }
}

export function makeService(ctx, home, extra = {}) {
  return createSessionDeleteService(ctx, {}, { home, logger: silentLogger, version: PLUGIN_VERSION, ...extra })
}

/**
 * Unfinished journal records, read straight from the store.
 * The service no longer exposes a diagnostics snapshot: the trash list and the
 * journal are the supported surfaces, and tests assert on those.
 * @param {string} home - temporary `$DSH_HOME`.
 * @returns {Promise<object[]>} operations with neither a done nor a rolled-back marker.
 */
export async function unfinishedOperations(home) {
  const store = createJournalStore({ dir: journalDir(home), logger: silentLogger })
  return store.listUnfinished()
}

export async function expectRejectCode(promise, code) {
  try {
    await promise
  } catch (error) {
    assert.equal(error?.code, code, `expected rejection code ${code}, got ${error?.code}: ${error?.message}`)
    return error
  }
  assert.fail(`expected rejection with code ${code}`)
}

export async function auditRecords(home) {
  const text = await readFile(auditPath(home), 'utf8')
  return text.split('\n').filter(line => line.trim() !== '').map(line => JSON.parse(line))
}
