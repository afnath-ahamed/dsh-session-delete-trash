import { join } from 'node:path'
import { mkdir, readFile, readdir } from 'node:fs/promises'
import { isEntryId, isSessionId } from '../shared/ids.js'
import { writeAtomic } from './journal.js'

/**
 * Trash manifest: the index of moved session directories.
 *
 * The manifest is a single JSON file written atomically; every mutation runs on
 * one in-process promise chain so overlapping requests cannot interleave a
 * read-modify-write. On load the manifest is reconciled against the entries
 * directory: rows whose directory is gone are dropped, and directories without
 * a row are re-adopted when their log header can be read (otherwise they are
 * listed as unreadable and never restored automatically).
 */

/** Current on-disk schema version for the trash manifest. */
const MANIFEST_SCHEMA_VERSION = 1

function emptyManifest() {
  return { schemaVersion: MANIFEST_SCHEMA_VERSION, entries: [] }
}

/**
 * Create the trash manifest store.
 * @param {{ dir: string, logger?: { warn?: Function } }} options - trash root and logger.
 * @returns {object} store API.
 */
function createTrashStore({ dir, logger = console }) {
  const manifestPath = join(dir, 'manifest.json')
  const entriesRoot = join(dir, 'entries')
  let chain = Promise.resolve()
  /**
   * Text last written or read from disk. Every writer runs readManifest() first,
   * so this is reset on each read and can only skip a write when the content on
   * disk is known to be identical. A missing or unreadable manifest clears it.
   */
  let manifestTextOnDisk
  /**
   * Whether the manifest on disk needs reconciling to rewrite it: the last read
   * had to drop malformed rows, or the file was missing or unreadable. Baseline
   * rewrote in those cases, so a corrupt manifest still heals on the next list.
   */
  let manifestNeedsRewrite = false

  /** Run one manifest mutation exclusively. */
  function exclusive(run) {
    const result = chain.then(run, run)
    chain = result.then(() => undefined, () => undefined)
    return result
  }

  async function readManifest() {
    try {
      const text = await readFile(manifestPath, 'utf8')
      const parsed = JSON.parse(text)
      if (parsed === null || typeof parsed !== 'object' || !Array.isArray(parsed.entries)) {
        throw new TypeError('manifest has no entries array')
      }
      // Trust this text only because it came from disk on this call.
      manifestTextOnDisk = text
      const valid = parsed.entries.filter(entry => isEntryId(entry?.entryId) && isSessionId(entry?.sessionId))
      manifestNeedsRewrite = valid.length !== parsed.entries.length
      return {
        schemaVersion: Number.isSafeInteger(parsed.schemaVersion) ? parsed.schemaVersion : 1,
        entries: valid,
      }
    } catch (error) {
      // Missing, unreadable, or malformed: the cached text is no longer known to
      // match the disk, so the next write must go through.
      manifestTextOnDisk = undefined
      // A missing or corrupt manifest was repaired with a clean write by every
      // reconcile before the no-op skip existed. Keep that: the next reconcile
      // (or mutation) writes a valid manifest instead of leaving the bad file.
      manifestNeedsRewrite = true
      if (error !== null && typeof error === 'object' && error.code === 'ENOENT') return emptyManifest()
      logger.warn?.(`trash: unreadable manifest, starting empty: ${String(error)}`)
      return emptyManifest()
    }
  }

  async function writeManifest(manifest) {
    const text = JSON.stringify(manifest, null, 2)
    // Skip the write when this exact content is already on disk: reconcile runs
    // on every boot and every list, and rewriting an unchanged manifest is pure
    // I/O. readManifest() runs first in every writer, so this only skips when the
    // on-disk bytes are known to be identical.
    if (text === manifestTextOnDisk) return
    await mkdir(entriesRoot, { recursive: true })
    await writeAtomic(manifestPath, text)
    manifestTextOnDisk = text
    manifestNeedsRewrite = false
  }

  /**
   * All manifest rows, newest first.
   * @returns {Promise<object[]>} entries.
   */
  function list() {
    return exclusive(async () => {
      const manifest = await readManifest()
      return [...manifest.entries].sort((left, right) => right.deletedAt - left.deletedAt)
    })
  }

  /**
   * Add one entry, keeping the newest-first order.
   * @param {object} entry - entry record.
   * @returns {Promise<void>} resolution after durability.
   */
  function add(entry) {
    return exclusive(async () => {
      const manifest = await readManifest()
      const entries = manifest.entries.filter(existing => existing.entryId !== entry.entryId)
      entries.push(entry)
      await writeManifest({ schemaVersion: MANIFEST_SCHEMA_VERSION, entries })
    })
  }

  /**
   * Remove one entry by id. Missing ids are a no-op.
   * @param {string} entryId - entry id.
   * @returns {Promise<void>} resolution after durability.
   */
  function remove(entryId) {
    return exclusive(async () => {
      const manifest = await readManifest()
      const entries = manifest.entries.filter(entry => entry.entryId !== entryId)
      await writeManifest({ schemaVersion: MANIFEST_SCHEMA_VERSION, entries })
    })
  }

  /**
   * Remove many entries in one read-modify-write.
   *
   * A batch of N single removals rewrites and fsyncs the whole manifest N times;
   * purging or restoring a family did exactly that. One atomic write leaves the
   * same final manifest, and a crash still sees either all rows or none.
   * @param {string[]} entryIds - entry ids to drop.
   * @returns {Promise<void>} resolution after durability.
   */
  function removeMany(entryIds) {
    if (!Array.isArray(entryIds) || entryIds.length === 0) return Promise.resolve()
    return exclusive(async () => {
      const manifest = await readManifest()
      const doomed = new Set(entryIds)
      const entries = manifest.entries.filter(entry => !doomed.has(entry.entryId))
      if (entries.length === manifest.entries.length) return
      await writeManifest({ schemaVersion: MANIFEST_SCHEMA_VERSION, entries })
    })
  }

  /**
   * The directory that holds one entry's moved session.
   * @param {string} entryId - entry id.
   * @returns {string} absolute directory.
   */
  function entryDir(entryId) {
    if (!isEntryId(entryId)) throw new TypeError('trash: invalid entry id')
    return join(entriesRoot, entryId)
  }

  /**
   * Reconcile rows against the entries directory and persist the result.
   * @param {{ readHeader?: (entryId: string) => Promise<object | undefined> }} [options] - header reader for orphan adoption.
   * @returns {Promise<object[]>} the reconciled entries.
   */
  function reconcile({ readHeader } = {}) {
    return exclusive(async () => {
      const manifest = await readManifest()
      await mkdir(entriesRoot, { recursive: true })
      let names
      try {
        names = await readdir(entriesRoot, { withFileTypes: true })
      } catch {
        names = []
      }
      const directories = new Set(names.filter(entry => entry.isDirectory()).map(entry => entry.name))
      const kept = manifest.entries.filter(entry => directories.has(entry.entryId))
      const keptIds = new Set(kept.map(entry => entry.entryId))
      const adopted = []
      for (const name of directories) {
        if (!isEntryId(name)) continue
        if (keptIds.has(name)) continue
        let header
        try {
          header = await readHeader?.(name)
        } catch {
          header = undefined
        }
        if (header !== undefined && isSessionId(header.id)) {
          adopted.push({
            entryId: name,
            sessionId: header.id,
            projectDir: '',
            sessionDirName: name,
            sizeBytes: 0,
            deletedAt: Date.now(),
            origin: 'recovered',
            unreadable: true,
          })
        }
      }
      const entries = [...kept, ...adopted].sort((left, right) => right.deletedAt - left.deletedAt)
      // Only a reconcile that changed something needs to write. The common quiet
      // list used to stringify the whole manifest just to learn the text was
      // identical; the counts say whether rows changed, and the flag covers a
      // last read that was malformed, missing, or unreadable and must be healed.
      const changed = adopted.length > 0 || kept.length !== manifest.entries.length || manifestNeedsRewrite
      if (changed) await writeManifest({ schemaVersion: MANIFEST_SCHEMA_VERSION, entries })
      return entries
    })
  }

  return { dir, entriesRoot, list, add, remove, removeMany, entryDir, reconcile, manifestPath }
}

export { createTrashStore, MANIFEST_SCHEMA_VERSION }
