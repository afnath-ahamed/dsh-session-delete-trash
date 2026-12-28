import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { writeFile } from 'node:fs/promises'
import { constants, zstdCompressSync } from 'node:zlib'
import {
  encodeSegment, readCompressedFirstLine, readFirstLine, resolveSessionDirectory,
} from '../../src/index.js'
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

test('readCompressedFirstLine decodes the header zstd frame and never guesses on bad input', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const headerLine = JSON.stringify({ type: 'session', id: 's-zstd', cwd: 'D:\\work\\compressed' })
  const eventLine = JSON.stringify({ type: 'assistant/message', seq: 0, time: 1700000000001, data: { hello: 'world' } })
  const options = { params: { [constants.ZSTD_c_checksumFlag]: 1 } }
  // DSH's container: a header frame followed by arbitrarily many event frames.
  const firstFrame = zstdCompressSync(Buffer.from(`${headerLine}\n`, 'utf8'), options)
  const eventFrame = zstdCompressSync(Buffer.from(`${eventLine}\n`.repeat(2000), 'utf8'), options)
  const file = join(home, 'session.v4.jsonl.zstd')
  await writeFile(file, Buffer.concat([firstFrame, eventFrame]))

  assert.equal(await readCompressedFirstLine(file), headerLine,
    'only the first frame is decoded, and it yields exactly the session header line')
  assert.equal(JSON.parse(await readCompressedFirstLine(file)).cwd, 'D:\\work\\compressed')

  // A prefix that stops inside the header frame is unreadable, not an error.
  assert.equal(await readCompressedFirstLine(file, 12), undefined)
  // A stream truncated inside its first frame is unreadable.
  await writeFile(file, firstFrame.subarray(0, firstFrame.length - 3))
  assert.equal(await readCompressedFirstLine(file), undefined)
  // Plain JSON is not a zstd stream, even if it carries a .zstd name.
  await writeFile(file, `${headerLine}\n`, 'utf8')
  assert.equal(await readCompressedFirstLine(file), undefined)
  // A corrupt frame checksum is rejected by the decoder and reported as unreadable.
  const corrupt = Buffer.from(firstFrame)
  corrupt[corrupt.length - 1] ^= 0xFF
  await writeFile(file, corrupt)
  assert.equal(await readCompressedFirstLine(file), undefined)
  // Missing file.
  assert.equal(await readCompressedFirstLine(join(home, 'absent.jsonl.zstd')), undefined)
})
