// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { computed, nextTick, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import FileViewer from '~/components/files/FileViewer.vue'
import { tt } from '~~/modules/locales/runtime'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('owns a fresh object URL only while the working file is shown as an image', async () => {
  for (const [name, value] of Object.entries({ computed, nextTick, ref, watch, tt })) vi.stubGlobal(name, value)
  const create = vi.spyOn(URL, 'createObjectURL').mockReturnValueOnce('blob:first').mockReturnValueOnce('blob:second')
  const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  const path = '/work/chart.svg'
  const wrapper = mount(FileViewer, {
    props: {
      path, source: false, loading: false, error: '', tabSize: 2, lines: null, wrap: false, desktop: false, scrollRequest: 0,
      content: { path, text: '<svg/>', size: 6, mime: 'text/plain', etag: 'abc', modifiedAt: '', notModified: false, binary: false, tooLarge: false, truncated: false }
    },
    global: { mocks: { tt }, stubs: { UiEmpty: true, UiIcon: true, UiButton: true, Virtualizer: true, TranscriptMarkdownBlock: true } }
  })
  expect(wrapper.get('img').attributes('src')).toBe('blob:first')
  expect((create.mock.calls[0]![0] as Blob).type).toBe('image/svg+xml')
  await wrapper.setProps({ source: true })
  expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:first')
  await wrapper.setProps({ source: false })
  expect(wrapper.get('img').attributes('src')).toBe('blob:second')
  wrapper.unmount()
  expect(revoke.mock.calls).toEqual([['blob:first'], ['blob:second']])
})
