// A cordis ctx exposes services as plain properties; `get` is the older
// accessor. Either may be missing or throw, so every lookup is guarded and
// an unavailable optional service must never take the whole plugin down.
function readService(ctx, name) {
  try {
    if (ctx[name] !== undefined) return ctx[name]
  } catch { /* fall through to the accessor */ }
  try {
    return typeof ctx.get === 'function' ? ctx.get(name) : undefined
  } catch {
    return undefined
  }
}

export { readService }
