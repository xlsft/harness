// @vitest-environment happy-dom
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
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
    props: { hunks, path: 'file', commentable: true, comments },
    global: { mocks: { tt }, components: { DiffDraft, UiButton }, stubs: { UiKeys: true, UiIcon: true } }
  })
}

it('pairs only adjacent changes inside each hunk and keeps both context coordinates', async () => {
  const view = patch()
  await view.setProps({ mode: 'split' })
  const rows = view.findAll('.grid-cols-2')
  expect(rows.map(row => row.findAll('div').map(side => side.text()))).toEqual([
    ['2old', '5new'], ['3removed', ''], ['4same', '6same'], ['5last', ''], ['', '21first']
  ])
  expect(rows[4]!.classes()).toContain('border-t')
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
