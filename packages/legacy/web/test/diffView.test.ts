// @vitest-environment happy-dom
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import UiTabs from '~~/modules/ui/components/navigation/tabs/Tabs.vue'
import UiTextarea from '~~/modules/ui/components/form/textarea/Textarea.vue'
import DiffThread from '~/components/diff/Thread.vue'
import DiffDraft from '~/components/diff/Draft.vue'
import View from '~/components/diff/View.vue'
import type { DiffComment } from '~/lib/review'
import { tt } from '~~/modules/locales/runtime'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'

enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())

function patch(comments: DiffComment[] = []) {
  for (const [key, fn] of Object.entries({ computed, ref, reactive, watch, nextTick })) vi.stubGlobal(key, fn)
  const hunks = [
    { oldStart: 2, oldLines: 4, newStart: 5, newLines: 2, lines: ['-old', '-removed', '+new', ' same', '-last'] },
    { oldStart: 20, oldLines: 0, newStart: 21, newLines: 1, lines: ['+first'] }
  ]
  return mount(View, {
    attachTo: document.body,
    props: { hunks, path: 'file', commentable: true, comments },
    global: { mocks: { tt }, components: { DiffDraft, DiffThread, UiButton, UiTabs, UiTextarea }, stubs: { UiKeys: true, UiIcon: true } }
  })
}

it('selects the path as a unit and only code within each diff row', async () => {
  const view = patch()
  expect(view.get('.select-all').text()).toBe('file')
  expect(view.findAll('.select-text').map(node => node.text())).toEqual(['old', 'removed', 'new', 'same', 'last', 'first'])
  await view.setProps({ mode: 'split' })
  expect(view.findAll('.select-text').map(node => node.text())).toEqual(['old', 'new', 'removed', 'same', 'same', 'last', 'first'])
})

it('pairs only adjacent changes inside each hunk and keeps both context coordinates', async () => {
  const view = patch()
  await view.setProps({ mode: 'split' })
  const rows = view.findAll('.grid-cols-2')
  expect(rows.map(row => row.findAll('div').map(side => side.text()))).toEqual([
    ['2old', '5new'], ['3removed', ''], ['4same', '6same'], ['5last', ''], ['', '21first']
  ])
  expect(rows[4]!.classes()).toContain('border-t')
})

it('restores separate unsaved notes when switching lines without publishing them', async () => {
  const view = patch()
  const open = (line: number) => view.get(`[aria-label="Comment on line ${line}"]`).trigger('click')
  const draft = () => view.get<HTMLTextAreaElement>('textarea[data-draft]')
  await open(3)
  await draft().setValue('First')
  await open(21)
  await draft().setValue('Second')
  await open(3)
  expect(draft().element.value).toBe('First')
  await open(21)
  expect(draft().element.value).toBe('Second')
  expect(view.emitted('update:comments')).toBeUndefined()
})

it('places comments once per matching line and keeps a removed draft with its original coordinates', async () => {
  const original: DiffComment = { id: '1', path: 'file', side: 'new', line: 1, hunk: 0, code: 'same', sign: ' ', text: 'First' }
  const view = patch([original, { ...original, id: '2', text: 'Second' }, { ...original, path: 'other', text: 'Hidden' }])
  expect(view.text()).toMatch(/sameFirst.*Second/)
  expect(view.text()).not.toContain('Hidden')
  await view.get('[aria-label="Comment on line 3"]').trigger('click')
  await view.get('textarea[data-draft]').setValue('Remember')
  await view.setProps({ hunks: [] })
  expect(view.text()).toContain('Line 3 changed:')
  await view.get('textarea[data-draft]').trigger('keydown', { key: 'Enter', ctrlKey: true })
  const [comments] = view.emitted<[DiffComment[]]>('update:comments')![0]!
  expect(comments.at(-1)).toMatchObject({ side: 'old', line: 3, code: 'removed', sign: '-', text: 'Remember' })
})

it('keeps an identical line in a later hunk distinct when opening and saving a draft', async () => {
  const view = patch()
  const hunk = { oldStart: 3, oldLines: 0, newStart: 4, newLines: 1, lines: ['+same'] }
  await view.setProps({ hunks: [hunk, hunk] })
  const buttons = view.findAll('[aria-label="Comment on line 4"]')
  await buttons[1]!.trigger('click')
  const area = view.get('textarea[data-draft]')
  expect(buttons[1]!.element.compareDocumentPosition(area.element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  await area.setValue('Keep the second')
  await area.trigger('keydown', { key: 'Enter', metaKey: true })
  const [comments] = view.emitted<[DiffComment[]]>('update:comments')![0]!
  expect(comments[0]).toMatchObject({ hunk: 1, line: 4, text: 'Keep the second' })
  await view.setProps({ comments })
  expect(buttons[1]!.element.compareDocumentPosition(view.findAll('button').find(button => button.text() === 'Edit')!.element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

it('retains the original hunk if a line disappears before saving', async () => {
  const view = patch()
  await view.get('[aria-label="Comment on line 21"]').trigger('click')
  await view.get('textarea[data-draft]').setValue('Last line')
  await view.setProps({ hunks: [] })
  await view.get('textarea[data-draft]').trigger('keydown', { key: 'Enter', ctrlKey: true })
  const [comments] = view.emitted<[DiffComment[]]>('update:comments')![0]!
  expect(comments[0]).toMatchObject({ hunk: 1, line: 21, text: 'Last line' })
})

it('submits a trimmed reply once after composition and leaves delivery to the session', async () => {
  const comment: DiffComment = { id: 'sent', sent: true, path: 'file', side: 'new', line: 6, hunk: 0, code: 'same', sign: ' ', text: 'First' }
  const view = patch([comment])
  await view.setProps({ threadOf: () => [{ text: comment.text, reply: null }] })
  const reply = view.get<HTMLTextAreaElement>('[aria-label="Reply"]')
  await reply.setValue(' second ')
  await reply.trigger('keydown', { key: 'Enter', isComposing: true })
  await reply.trigger('keydown', { key: 'Enter', shiftKey: true })
  expect(view.emitted('reply')).toBeUndefined()
  await reply.trigger('keydown', { key: 'Enter' })
  await reply.trigger('keydown', { key: 'Enter' })
  expect(view.emitted('reply')).toEqual([[comment, 'second']])
  expect(reply.element.value).toBe('')
})

it('edits and clears only the selected comment while keeping other files intact', async () => {
  const selected: DiffComment = { id: 'a', path: 'file', side: 'old', line: 2, hunk: 0, code: 'old', sign: '-', text: 'First' }
  const other = { ...selected, id: 'b', path: 'another' }
  const view = patch([selected, other])
  const edit = () => view.findAll('button').find(button => button.text() === 'Edit')!.trigger('click')
  await edit()
  await view.get('textarea[data-draft]').setValue('  Revised  ')
  await view.get('textarea[data-draft]').trigger('keydown', { key: 'Enter', metaKey: true })
  const [updated] = view.emitted<[DiffComment[]]>('update:comments')![0]!
  expect(updated).toEqual([{ ...selected, text: 'Revised' }, other])
  expect(selected.text).toBe('First')
  await view.setProps({ comments: updated })
  await edit()
  await view.get('textarea[data-draft]').setValue('')
  await view.get('textarea[data-draft]').trigger('keydown', { key: 'Enter', metaKey: true })
  expect(view.emitted('update:comments')![1]).toEqual([[other]])
})

it('keeps drafts across keyboard layout switches and hides the switch for new files', async () => {
  const comment: DiffComment = { id: 'sent', sent: true, path: 'file', side: 'new', line: 6, hunk: 0, code: 'same', sign: ' ', text: 'First' }
  const view = patch([comment])
  await view.setProps({ threadOf: () => [{ text: comment.text, reply: null }] })
  await view.get('[aria-label="Reply"]').setValue('pending reply')
  await view.get('[aria-label="Comment on line 3"]').trigger('click')
  expect(document.activeElement).toBe(view.get('textarea[data-draft]').element)
  await view.get('textarea[data-draft]').setValue('pending note')
  const tabs = view.findAll('[role="tab"]')
  expect(tabs.map(tab => tab.text())).toEqual(['Unified', 'Split'])
  await tabs[0]!.trigger('keydown', { key: 'ArrowRight' })
  expect(tabs[1]!.attributes('aria-selected')).toBe('true')
  expect(view.text()).toContain('Comments on this file show in the Unified view.')
  expect(view.find('textarea').exists()).toBe(false)
  await tabs[1]!.trigger('keydown', { key: 'Home' })
  expect(view.get<HTMLTextAreaElement>('textarea[data-draft]').element.value).toBe('pending note')
  expect(view.get<HTMLTextAreaElement>('[aria-label="Reply"]').element.value).toBe('pending reply')
  expect(view.emitted('reply')).toBeUndefined()
  expect(view.emitted('update:comments')).toBeUndefined()
  await view.setProps({ hunks: [{ oldStart: 0, oldLines: 0, newStart: 1, newLines: 1, lines: ['+new'] }] })
  expect(view.find('[role="tablist"]').exists()).toBe(false)
})
