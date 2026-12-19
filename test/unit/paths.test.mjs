import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { resolveSessionDirectory } from '../../src/host/paths.js'
import { encodeSegment } from '../../src/shared/ids.js'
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