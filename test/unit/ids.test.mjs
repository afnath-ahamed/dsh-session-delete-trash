import test from 'node:test'
import assert from 'node:assert/strict'
import { encodeSegment, isEntryId, isOperationId, isSessionId, newEntryId, newOperationId } from '../../src/shared/ids.js'

test('encodeSegment leaves safe ids literal and escapes everything else', () => {
  assert.equal(encodeSegment('session-abc_123'), 'session-abc_123')
  assert.equal(encodeSegment('a/b'), 'a~002Fb')
  assert.equal(encodeSegment('a\\b'), 'a~005Cb')
  assert.equal(encodeSegment('a:b'), 'a~003Ab')
  assert.equal(encodeSegment('~'), '~007E')
  assert.equal(encodeSegment('é'), '~00E9')
  assert.equal(encodeSegment('.'), '~002E')
  assert.equal(encodeSegment('..'), '~002E~002E')
  const emoji = '\u{1F600}'
  assert.equal(encodeSegment(emoji), '~D83D~DE00')
  assert.throws(() => encodeSegment(''))
})

test('isSessionId accepts ordinary ids and rejects path/control characters', () => {
  assert.equal(isSessionId('session-abc_123'), true)
  assert.equal(isSessionId('im:weixin_foo@im.wechat'), true)
  assert.equal(isSessionId(''), false)
  assert.equal(isSessionId('.'), false)
  assert.equal(isSessionId('..'), false)
  assert.equal(isSessionId('a/b'), false)
  assert.equal(isSessionId('a\\b'), false)
  assert.equal(isSessionId('a\u0000b'), false)
  assert.equal(isSessionId('a\nb'), false)
  assert.equal(isSessionId('x'.repeat(513)), false)
  assert.equal(isSessionId(42), false)
  assert.equal(isSessionId(null), false)
})

test('minted ids pass their validators', () => {
  assert.equal(isOperationId(newOperationId()), true)
  assert.equal(isEntryId(newEntryId()), true)
  assert.equal(isOperationId('../evil'), false)
  assert.equal(isOperationId('short'), false)
  assert.equal(isEntryId('tr_../evil'), false)
  assert.equal(isEntryId('tr_abc'), false)
})