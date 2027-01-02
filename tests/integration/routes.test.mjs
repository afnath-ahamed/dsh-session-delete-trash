import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { cleanup, addSession, makeCtx, makeHome, makeService, makeWorkspace } from '../helpers.mjs'
import { API_PREFIX, registerRoutes } from '../../index.js'

function fakeConnection() {
  const routes = new Map()
  const connection = {
    fetch: {
      register(route) {
        if (routes.has(route.path)) throw new Error(`duplicate route ${route.path}`)
        routes.set(route.path, route)
        return async () => { routes.delete(route.path) }
      },
    },
  }
  return { connection, routes }
}

async function call(routes, name, body) {
  const route = routes.get(`${API_PREFIX}/${name}`)
  assert.ok(route, `route ${name} must be registered`)
  const request = new Request(`http://127.0.0.1${API_PREFIX}/${name}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body ?? {}),
  })
  const response = await route.fetch(request)
  return { status: response.status, body: await response.json() }
}

test('routes are exact POST routes under the authenticated /api prefix', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const { ctx } = makeCtx({ snapshots: [] })
  const service = makeService(ctx, home)
  const { connection, routes } = fakeConnection()
  const dispose = registerRoutes(connection, service)

  assert.equal(routes.size, 9)
  for (const [path, route] of routes) {
    assert.ok(path.startsWith('/api/dsh-session-delete-trash/'))
    assert.deepEqual(route.methods, ['POST'])
    assert.equal(route.requestBody, 'buffered')
    assert.equal(typeof route.fetch, 'function')
  }
  await dispose()
  assert.equal(routes.size, 0)
})

test('end-to-end over the route: estimate → delete → list → restore → purge', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const session = await addSession({ home, id: 'session-route-1' })
  const workspace = makeWorkspace('ws-route', ['session-route-1'])
  const { ctx } = makeCtx({ snapshots: [session], workspaces: [workspace] })
  const service = makeService(ctx, home)
  await service.init()
  const { connection, routes } = fakeConnection()
  registerRoutes(connection, service)

  const estimate = await call(routes, 'estimate', { sessionId: 'session-route-1' })
  assert.equal(estimate.status, 200)
  assert.equal(estimate.body.ok, true)
  assert.equal(estimate.body.targetCount, 1)

  const deleted = await call(routes, 'delete', { sessionId: 'session-route-1', operationId: 'op_route_0001', title: 'Route test' })
  assert.equal(deleted.status, 200)
  assert.equal(deleted.body.ok, true)
  assert.equal(deleted.body.entries.length, 1)
  const entryId = deleted.body.entries[0].entryId

  const listed = await call(routes, 'list', {})
  assert.equal(listed.status, 200)
  assert.equal(listed.body.entries.length, 1)

  const restored = await call(routes, 'restore', { entryIds: [entryId] })
  assert.equal(restored.status, 200)
  assert.equal(restored.body.restored.length, 1)

  const deletedAgain = await call(routes, 'delete', { sessionId: 'session-route-1', title: 'Route test' })
  const purged = await call(routes, 'purge', { entryIds: [deletedAgain.body.entries[0].entryId] })
  assert.equal(purged.status, 200)
  assert.equal(purged.body.purged, 1)

  const listedAfterPurge = await call(routes, 'list', {})
  assert.equal(listedAfterPurge.status, 200)
  assert.equal(listedAfterPurge.body.entries.length, 0)
})

test('delete-workspace-sessions validates the workspace id and returns the bulk outcome', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const session = await addSession({ home, id: 'session-route-workspace' })
  const workspace = makeWorkspace('ws-route-workspace', ['session-route-workspace'], 'C:\\proj\\app', [
    { id: 'session-route-workspace' },
  ])
  const { ctx } = makeCtx({ snapshots: [session], workspaces: [workspace] })
  const service = makeService(ctx, home)
  await service.init()
  const { connection, routes } = fakeConnection()
  registerRoutes(connection, service)

  const missing = await call(routes, 'delete-workspace-sessions', {})
  assert.equal(missing.status, 400)
  assert.equal(missing.body.code, 'bad-request')

  const counts = await call(routes, 'workspace-counts', {})
  assert.equal(counts.status, 200)
  assert.equal(counts.body.ok, true)
  assert.deepEqual(counts.body.counts, { 'ws-route-workspace': 1 })

  const deleted = await call(routes, 'delete-workspace-sessions', { workspaceId: 'ws-route-workspace' })
  assert.equal(deleted.status, 200)
  assert.equal(deleted.body.ok, true)
  assert.equal(deleted.body.deleted, 1)
  assert.equal(deleted.body.remaining, 0)
  assert.deepEqual(deleted.body.deletedSessionIds, ['session-route-workspace'])
  assert.deepEqual(deleted.body.failed, [])
})

test('a running session is refused with HTTP 409 and a retryable code', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const session = await addSession({ home, id: 'session-route-live' })
  const activity = new Map([['session-route-live', [{ kind: 'turn' }]]])
  const { ctx } = makeCtx({ snapshots: [session], activity })
  const service = makeService(ctx, home)
  await service.init()
  const { connection, routes } = fakeConnection()
  registerRoutes(connection, service)

  const refused = await call(routes, 'delete', { sessionId: 'session-route-live' })
  assert.equal(refused.status, 409)
  assert.equal(refused.body.ok, false)
  assert.equal(refused.body.code, 'live')
  assert.equal(refused.body.retryable, true)
})

test('malformed JSON and missing ids are 400 bad-request', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const { ctx } = makeCtx({ snapshots: [] })
  const service = makeService(ctx, home)
  await service.init()
  const { connection, routes } = fakeConnection()
  registerRoutes(connection, service)

  const bad = await call(routes, 'delete', '{not-json')
  assert.equal(bad.status, 400)
  assert.equal(bad.body.code, 'bad-request')

  const missing = await call(routes, 'delete', {})
  assert.equal(missing.status, 400)
  assert.equal(missing.body.code, 'bad-request')

  const unknown = await call(routes, 'restore', { entryIds: ['tr_unknown_0001'] })
  assert.equal(unknown.status, 404)
  assert.equal(unknown.body.code, 'not-found')
})

test('apply() registers the routes and disposes them; boot init stays inside DSH_HOME', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const previous = process.env.DSH_HOME
  process.env.DSH_HOME = home
  try {
    const { default: plugin } = await import('../../index.js')
    assert.equal(plugin.name, 'dsh-session-delete-trash')
    assert.deepEqual(plugin.inject, ['connection'])
    const { connection, routes } = fakeConnection()
    const disposers = []
    const ctx = {
      connection,
      get: () => undefined,
      effect(fn) { const disposer = fn(); if (typeof disposer === 'function') disposers.push(disposer); return () => {} },
    }
    plugin.apply(ctx)
    assert.equal(routes.size, 9)
    await new Promise(resolve => setTimeout(resolve, 150))
    const { pathExists } = await import('../../index.js')
    assert.equal(await pathExists(`${home}/plugin-data/dsh-session-delete-trash/trash`), true)
    for (const disposer of disposers.reverse()) await disposer()
    assert.equal(routes.size, 0)
  } finally {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
  }
})

test('disposing before the deferred boot init fires leaves the profile untouched', async (t) => {
  // Init is deferred off the boot critical path, so a reload can tear the fiber
  // down before the deferred tick runs. Without the `disposed` guard, that late
  // init would create directories in a profile that no longer owns the service.
  const home = await makeHome()
  t.after(() => cleanup(home))
  const previous = process.env.DSH_HOME
  process.env.DSH_HOME = home
  try {
    const { default: plugin } = await import('../../index.js')
    const { connection, routes } = fakeConnection()
    const disposers = []
    const ctx = {
      connection,
      get: () => undefined,
      effect(fn) { const disposer = fn(); if (typeof disposer === 'function') disposers.push(disposer); return () => {} },
    }
    plugin.apply(ctx)
    assert.equal(routes.size, 9)

    // Tear the fiber down in the same tick, before setTimeout(..., 0) can run.
    for (const disposer of disposers.reverse()) await disposer()
    await new Promise(resolve => setTimeout(resolve, 150))

    const { pathExists } = await import('../../index.js')
    assert.equal(await pathExists(`${home}/plugin-data/dsh-session-delete-trash/trash`), false)
  } finally {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
  }
})

test('restore reports a removed project and the reattach route recreates and attaches it', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const projectDir = join(home, 'project-folder')
  await mkdir(projectDir, { recursive: true })
  const session = await addSession({ home, id: 'session-route-reattach', cwd: projectDir })
  const workspace = makeWorkspace('ws-route-reattach', ['session-route-reattach'], projectDir)
  workspace.title = 'Route Project'
  const workspaces = [workspace]
  const { ctx } = makeCtx({ snapshots: [session], workspaces })
  const service = makeService(ctx, home)
  await service.init()
  const { connection, routes } = fakeConnection()
  registerRoutes(connection, service)

  const deleted = await call(routes, 'delete', { sessionId: 'session-route-reattach', operationId: 'op_route_0002', title: 'Reattach' })
  assert.equal(deleted.status, 200)
  const entry = deleted.body.entries[0]
  // The user deletes the project from DSH after the session was trashed.
  workspaces.splice(0, workspaces.length)

  const restored = await call(routes, 'restore', { entryIds: [entry.entryId] })
  assert.equal(restored.status, 200)
  const report = restored.body.restored[0].workspace
  assert.equal(report.status, 'missing')
  assert.equal(report.canRecreate, true)
  assert.equal(report.path, projectDir)
  assert.equal(report.title, 'Route Project')

  const reattached = await call(routes, 'reattach', {
    sessionId: 'session-route-reattach', workspaceId: 'ws-route-reattach', path: report.path, title: report.title,
  })
  assert.equal(reattached.status, 200)
  assert.equal(reattached.body.ok, true)
  assert.equal(reattached.body.workspace.title, 'Route Project')
  assert.equal(workspaces.length, 1)
  assert.ok(workspaces[0].sessionIds.includes('session-route-reattach'))

  const missingSession = await call(routes, 'reattach', {})
  assert.equal(missingSession.status, 400)
  assert.equal(missingSession.body.code, 'bad-request')

  const folderGone = await call(routes, 'reattach', { sessionId: 'session-route-reattach', path: join(home, 'nope') })
  assert.equal(folderGone.status, 404)
  assert.equal(folderGone.body.code, 'project-folder-missing')
})
