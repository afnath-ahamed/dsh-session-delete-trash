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

  // Boot-time reconciliation and journal replay must never prevent the plugin
  // from loading; failures are logged and every later operation still refuses
  // loudly on its own.
  void service.init()
}

export default { name, inject, apply }