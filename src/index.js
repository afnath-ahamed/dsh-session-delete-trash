/**
 * Host entry point for @afnath-ahamed/dsh-session-delete-trash.
 *
 * The plugin hard-depends on the Connection (the authenticated transport) only;
 * every other host service is read through feature-detected adapters so a
 * missing service degrades the feature instead of parking the plugin in
 * `pending`.
 */

import { createSessionDeleteService } from './host/service.js'
import { registerRoutes } from './host/routes.js'

/** Bundle name; must match the package name in package.json. */
export const name = 'dsh-session-delete-trash'

/** Hard dependency: the Connection carries the authenticated fetch channel. */
export const inject = ['connection']

/**
 * Mount the service and its routes.
 * @param {object} ctx - plugin context.
 * @param {object} [config] - reserved plugin configuration.
 */
export function apply(ctx, config = {}) {
  const service = createSessionDeleteService(ctx, config)

  ctx.effect(() => {
    const dispose = registerRoutes(ctx.connection, service)
    return () => dispose()
  }, 'dsh-session-delete-trash: authenticated routes')

  ctx.effect(() => () => service.dispose(), 'dsh-session-delete-trash: service')

  // Boot-time reconciliation and journal replay must never sit on DSH's startup
  // critical path: `loader.await()` blocks the app until every plugin's
  // activation settles, so starting this work inside apply() would delay launch.
  // Deferring it is safe because no operation depends on it having run first —
  // listTrash() reconciles on its own, and the trash store and journal create
  // their directories and tolerate a missing one. It is a catch-up pass, not a
  // prerequisite, and service.init() still memoizes so it only ever runs once.
  const startInit = () => { void service.init() }
  if (typeof setTimeout === 'function') setTimeout(startInit, 0)
  else startInit()
}

export default { name, inject, apply }