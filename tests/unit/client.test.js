import { expect, test } from 'vitest'
import { createDialogs } from '../../src/client/dialogs.js'
import { buildTrashGroups } from '../../src/client/model.js'
import { createTranslator } from '../../src/client/locale.js'

test('unknown projects use the selected language without mutating the entry', () => {
  const entry = Object.freeze({ entryId: '1', sessionId: 'alpha' })
  const groups = buildTrashGroups([entry], '未知项目')
  expect(groups[0].project.name).toBe('未知项目')
})

test('confirmation renders untrusted titles as plain text and cancellation releases the modal', () => {
  const { t } = createTranslator({})
  const state = { currentClose: null }
  const { openConfirm } = createDialogs({ t, state })
  openConfirm({ title: '<img src=x>', body: '<script>demo</script>', confirmLabel: 'Delete' })
  expect(document.body.querySelector('img,script')).toBeNull()
  expect(document.body.textContent).toContain('<script>demo</script>')
  document.querySelector('button').click()
  expect(state.currentClose).toBeNull()
  expect(document.querySelector('.sesdel-trash-overlay')).toBeNull()
})
