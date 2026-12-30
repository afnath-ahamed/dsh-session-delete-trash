import { readFile, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { journalDir } from '../../tests/helpers.mjs'

// Only call with the fixture host stopped. Keep the real undo steps and
// reproduce a move interrupted between its last step and its commit.
export async function simulateInterruptedMove(home, interruptedMove) {
  if (!/^[a-zA-Z0-9_-]+$/.test(interruptedMove)) throw Error('Invalid fixture operation')
  const base = join(journalDir(home), interruptedMove)
  const record = JSON.parse(await readFile(base + '.json', 'utf8'))
  if (record.kind !== 'trash' || record.operationId !== interruptedMove) throw Error('Unexpected record')
  await writeFile(base + '.json', JSON.stringify({ ...record, phase: 'executing' }))
  await unlink(base + '.done')
}
