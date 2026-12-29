import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

/**
 * Host data-root resolution.
 *
 * Mirrors the host's own rule: an explicit non-blank `DSH_HOME` wins, otherwise
 * `~/.dsh`. `~/` prefixes expand against the home directory. The plugin never
 * guesses another root; if the host was started with a data root the plugin
 * cannot see, path probes simply fail and every operation refuses loudly.
 */


/**
 * Resolve the DSH data root.
 * @param {NodeJS.ProcessEnv} [env] - environment to read `DSH_HOME` from.
 * @param {string} [homeDirectory] - the user's home directory.
 * @returns {string} absolute data root.
 */
function resolveHome(env = process.env, homeDirectory = homedir()) {
  const configured = env.DSH_HOME
  const raw = typeof configured === 'string' && configured.trim().length > 0
    ? configured
    : join(homeDirectory, '.dsh')
  if (raw === '~') return homeDirectory
  if (raw.startsWith('~/') || raw.startsWith('~\\')) {
    return resolve(join(homeDirectory, raw.slice(2)))
  }
  return resolve(raw)
}

export { resolveHome }
