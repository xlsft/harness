// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { computed } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Media from '~/components/transcript/message/Media.vue'
import { tt } from '~~/modules/locales/runtime'
import { downloadBlob } from '~~/modules/platform/download'

vi.mock('~~/modules/platform/download', () => ({ downloadBlob: vi.fn() }))
afterEach(() => vi.unstubAllGlobals())

it('previews literal text and downloads unsupported files', async () => {
  vi.stubGlobal('computed', computed)
  const wrapper = mount(Media, {
    props: { files: [
      { kind: 'document', name: 'notes.txt', size: 3, mediaType: 'text/plain', url: 'data:text/plain,%3Cb%3E' },
      { kind: 'document', name: 'data.bin', size: 1, mediaType: 'application/octet-stream', url: 'data:application/octet-stream,A' }
    ] },
    global: {
      mocks: { tt },
      stubs: { UiIcon: true, UiModal: { template: '<section><slot /></section>' }, UiButton: true }
    }
  })
  const [text, binary] = wrapper.findAll('button')
  await text!.trigger('click')
  await flushPromises()
  expect(wrapper.get('pre').text()).toBe('<b>')
  await binary!.trigger('click')
  await flushPromises()
  expect(downloadBlob).toHaveBeenCalledWith('data.bin', expect.any(File))
  wrapper.unmount()
})
