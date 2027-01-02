import { isRetryable, statusOf, toPublicError } from '../shared/errors.js'

/**
 * HTTP surface, mounted on the authenticated Connection fetch channel.
 *
 * Every route lives under `/api/dsh-session-delete-trash/`, which the Connection
 * already guards with browser authentication and the Host/Origin admission
 * check — the plugin never registers a bare anonymous web route. Handlers speak
 * a JSON envelope: `{ ok: true, ... }` on success and
 * `{ ok: false, code, message, details, retryable }` on failure.
 */


/** Shared route prefix; the Connection serves `/api/...` exact Fetch routes. */
const API_PREFIX = '/api/dsh-session-delete-trash'

/** Maximum accepted request body. */
const BODY_LIMIT_BYTES = 1024 * 1024

function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

function failureResponse(error) {
  const publicError = toPublicError(error)
  return json({
    ok: false,
    code: publicError.code,
    message: publicError.message,
    details: publicError.details ?? null,
    retryable: isRetryable(publicError.code),
  }, statusOf(publicError.code))
}

async function readBody(request) {
  let text
  try {
    text = await request.text()
  } catch {
    throw toPublicError(new Error('unreadable request body'))
  }
  if (text.length > BODY_LIMIT_BYTES) {
    return {}
  }
  if (text.trim() === '') return {}
  try {
    const parsed = JSON.parse(text)
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    throw toPublicError(Object.assign(new Error('request body is not valid JSON'), { code: 'bad-request' }))
  }
}

/**
 * Build the route table.
 * @param {object} service - session-delete service.
 * @returns {Record<string, (body: object) => Promise<object>>} handlers by route name.
 */
function createHandlers(service) {
  return {
    estimate: async (body) => {
      if (typeof body.sessionId !== 'string' || body.sessionId === '') {
        throw toPublicError(Object.assign(new Error('sessionId is required'), { code: 'bad-request' }))
      }
      return service.estimate({ sessionId: body.sessionId })
    },
    delete: async (body) => {
      if (typeof body.sessionId !== 'string' || body.sessionId === '') {
        throw toPublicError(Object.assign(new Error('sessionId is required'), { code: 'bad-request' }))
      }
      const outcome = await service.trashSession({
        sessionId: body.sessionId,
        operationId: typeof body.operationId === 'string' ? body.operationId : undefined,
        title: typeof body.title === 'string' ? body.title : undefined,
      })
      return { ok: true, ...outcome }
    },
    undo: async (body) => {
      if (typeof body.operationId !== 'string' || body.operationId === '') {
        throw toPublicError(Object.assign(new Error('operationId is required'), { code: 'bad-request' }))
      }
      const outcome = await service.undoOperation({ operationId: body.operationId })
      return { ok: true, ...outcome }
    },
    list: async () => {
      const entries = await service.listTrash()
      return { ok: true, entries }
    },
    restore: async (body) => {
      const entryIds = Array.isArray(body.entryIds) ? body.entryIds.filter(id => typeof id === 'string') : []
      if (entryIds.length === 0) {
        throw toPublicError(Object.assign(new Error('entryIds is required'), { code: 'bad-request' }))
      }
      const outcome = await service.restoreEntries({ entryIds })
      return { ok: true, ...outcome }
    },
    reattach: async (body) => {
      if (typeof body.sessionId !== 'string' || body.sessionId === '') {
        throw toPublicError(Object.assign(new Error('sessionId is required'), { code: 'bad-request' }))
      }
      const outcome = await service.reattachWorkspace({
        sessionId: body.sessionId,
        workspaceId: typeof body.workspaceId === 'string' ? body.workspaceId : undefined,
        path: typeof body.path === 'string' ? body.path : undefined,
        title: typeof body.title === 'string' ? body.title : undefined,
      })
      return { ok: true, ...outcome }
    },
    purge: async (body) => {
      const all = body.all === true
      const entryIds = Array.isArray(body.entryIds) ? body.entryIds.filter(id => typeof id === 'string') : []
      if (!all && entryIds.length === 0) {
        throw toPublicError(Object.assign(new Error('entryIds or all is required'), { code: 'bad-request' }))
      }
      const outcome = await service.purgeEntries({ entryIds, all })
      return { ok: true, ...outcome }
    },
    'delete-workspace-sessions': async (body) => {
      if (typeof body.workspaceId !== 'string' || body.workspaceId === '') {
        throw toPublicError(Object.assign(new Error('workspaceId is required'), { code: 'bad-request' }))
      }
      const outcome = await service.deleteWorkspaceSessions({ workspaceId: body.workspaceId })
      return { ok: true, ...outcome }
    },
    'workspace-counts': async () => {
      const counts = typeof service.workspaceSessionCounts === 'function' ? service.workspaceSessionCounts() : {}
      return { ok: true, counts }
    },
  }
}

/**
 * Register every exact Fetch route on the Connection.
 * @param {object} connection - `ctx.connection`.
 * @param {object} service - session-delete service.
 * @returns {() => Promise<void>} disposer removing every route.
 */
function registerRoutes(connection, service) {
  const fetchService = connection?.fetch
  if (fetchService === undefined || typeof fetchService.register !== 'function') {
    throw new Error('dsh-session-delete-trash: connection.fetch.register is unavailable')
  }
  const handlers = createHandlers(service)
  const disposers = []
  for (const [name, handler] of Object.entries(handlers)) {
    const path = `${API_PREFIX}/${name}`
    disposers.push(fetchService.register({
      path,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: async (request) => {
        if (request.method !== 'POST') return json({ ok: false, code: 'bad-request' }, 400)
        try {
          const body = await readBody(request)
          return json(await handler(body))
        } catch (error) {
          return failureResponse(error)
        }
      },
    }))
  }
  return async () => {
    for (const dispose of [...disposers].reverse()) {
      try {
        await dispose()
      } catch {
        // A route already removed by fiber teardown is fine.
      }
    }
  }
}

export { registerRoutes, API_PREFIX, createHandlers }
