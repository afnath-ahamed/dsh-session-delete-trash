import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { writeFile } from 'node:fs/promises'
import { encodeSegment, readFirstLine, resolveSessionDirectory } from '../../src/index.js'
import { makeHome, cleanup, addSession } from '../helpers.mjs'

test('resolveSessionDirectory accepts only <sessions>/<project>/<encoded id>/<log>', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const session = await addSession({ home, id: 'session-good-1' })
  const directory = resolveSessionDirectory(home, 'session-good-1', session.snapshot)
  assert.equal(directory, session.dir)

  // wrong directory name for the id
  assert.throws(
    () => resolveSessionDirectory(home, 'session-other', session.snapshot),
    error => error.code === 'path-refused',
  )
  // a path outside the sessions root
  assert.throws(
    () => resolveSessionDirectory('/somewhere/else', 'session-good-1', session.snapshot),
    error => error.code === 'path-refused',
  )
  // non-JSONL / missing location
  assert.throws(
    () => resolveSessionDirectory(home, 'session-good-1', { header: {} }),
    error => error.code === 'not-materialized',
  )
  // traversal-shaped ids never get through validation
  for (const bad of ['..', '../x', 'a/b', 'a\\b', '']) {
    assert.throws(() => resolveSessionDirectory(home, bad, session.snapshot), error => error.code === 'bad-request')
  }
  // encoded segment itself contains no separator
  assert.equal(encodeSegment('a/b').includes('/'), false)
})
test('readFirstLine keeps concurrent reads separate', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const files = []
  for (let index = 0; index < 6; index += 1) {
    const file = join(home, `h${index}.jsonl`)
    await writeFile(file, `${JSON.stringify({ type: 'session', id: `s-${index}`, pad: 'x'.repeat(index * 7) })}\nsecond\n`, 'utf8')
    files.push(file)
  }
  // One shared buffer would let the longest read clobber the shorter ones, so
  // assert every concurrent result still matches its own file.
  const lines = await Promise.all(files.map(file => readFirstLine(file)))
  for (let index = 0; index < files.length; index += 1) {
    assert.equal(JSON.parse(lines[index]).id, `s-${index}`, `file ${index} must return its own header`)
  }
  assert.equal(await readFirstLine(join(home, 'absent.jsonl')), undefined)
})
