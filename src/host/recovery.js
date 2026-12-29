import { pathExists } from './paths.js'
import { rm } from 'node:fs/promises'

export function createRecovery({ journal, trash, logger, recordStep, settle, rollback }) {
  /** Finish a purge that was interrupted before its commit marker landed. */
  async function resumePurge(operation) {
    const removed = []
    for (const target of operation.targets ?? []) {
      if (typeof target.entryId !== 'string') continue
      const directory = trash.entryDir(target.entryId)
      if (await pathExists(directory)) {
        await rm(directory, { recursive: true, force: true })
      }
      removed.push(target.entryId)
      await recordStep(operation, {
        key: 'remove-directory',
        target: target.sessionId,
        undo: { type: 'none' },
      })
    }
    await trash.removeMany(removed)
    await settle(operation, 'committed')
    await journal.markDone(operation.operationId)
  }

  /** Replay every unfinished journal record. Never guesses: unknown records are skipped. */
  async function replay() {
    const unfinished = await journal.listUnfinished()
    for (const operation of unfinished) {
      try {
        if (operation.kind === 'purge') {
          await resumePurge(operation)
          continue
        }
        if (operation.phase === 'committed') {
          await journal.markDone(operation.operationId)
          continue
        }
        const failures = await rollback(operation)
        await journal.markRolledBack(operation.operationId)
        if (failures.length > 0) {
          logger.warn?.(`journal replay for ${operation.operationId} left ${failures.length} rollback failure(s)`)
        }
      } catch (error) {
        logger.warn?.(`journal replay failed for ${operation.operationId}: ${String(error)}`)
      }
    }
  }
  return replay
}
