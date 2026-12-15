// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Sent from '~/components/files/Sent.vue'
import { createSessionState } from '~/lib/session/reducer'
import { tt } from '~~/modules/locales/runtime'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function setup() {
  const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview')
  const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  const open = ref({ s: { kind: 'pdf', name: 'report.pdf', mime: 'text/html' } })
  const bytes = new Uint8Array([1, 2])
  const load = vi.fn(async () => ({ bytes, changed: false }))
  const useSentFiles = () => ({ open, load })
  for (const [name, value] of Object.entries({ computed, ref, watch, tt, useSentFiles, useToast: () => ({}), onBeforeUnmount })) vi.stubGlobal(name, value)
  const wrapper = mount(Sent, {
    props: { session: createSessionState('s') },
    global: {
      mocks: { tt },
      stubs: { UiPanel: { template: '<section><slot /></section>' }, UiIconButton: true, UiButton: true, TranscriptMarkdownBlock: true }
    }
  })
  return { wrapper, create, revoke, open }
}

it('does not allocate a preview when the file arrives after disposal', async () => {
  const { wrapper, create } = setup()
  wrapper.unmount()
  await flushPromises()
  expect(create).not.toHaveBeenCalled()
})

it('releases a sent preview on replacement and disposal while pinning the render MIME', async () => {
  const { wrapper, open, create, revoke } = setup()
  await flushPromises()
  expect(wrapper.get('iframe').attributes('src')).toBe('blob:preview')
  expect((create.mock.calls[0]![0] as Blob).type).toBe('application/pdf')
  open.value.s = { kind: 'svg', name: 'diagram.svg', mime: 'text/html' }
  await flushPromises()
  expect(wrapper.get('img').attributes('src')).toBe('blob:preview')
  expect((create.mock.calls[1]![0] as Blob).type).toBe('image/svg+xml')
  expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:preview')
  wrapper.unmount()
  expect(revoke).toHaveBeenCalledTimes(2)
})
