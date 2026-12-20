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
  const file = { kind: 'pdf', name: 'report.pdf', mime: 'text/html' }
  const open = ref({ s: file, other: file })
  const bytes = new Uint8Array([1, 2])
  const load = vi.fn(async () => ({ bytes, changed: false }))
  const useSentFiles = () => ({ open, load })
  for (const [name, value] of Object.entries({ computed, ref, watch, tt, useSentFiles, useToast: () => ({}), onBeforeUnmount })) vi.stubGlobal(name, value)
  const wrapper = mount(Sent, {
    props: { session: createSessionState('s') },
    global: {
      mocks: { tt },
      stubs: { UiPanel: { template: '<section><slot /></section>' }, UiIconButton: true, UiButton: true, MarkdownBlock: true }
    }
  })
  return { wrapper, create, revoke, open, load }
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

it('reloads an identical file reference when the owning session changes', async () => {
  const { wrapper, open, load, revoke } = setup()
  await flushPromises()
  await wrapper.setProps({ session: createSessionState('other') })
  await flushPromises()
  expect(load).toHaveBeenLastCalledWith('other', open.value.s)
  expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:preview')
  wrapper.unmount()
})

it('renders sent HTML as a sandboxed document without allocating a blob URL', async () => {
  const { wrapper, open, load, create } = setup()
  load.mockResolvedValueOnce({ bytes: new TextEncoder().encode('<p>Report</p>'), changed: true })
  open.value.s = { kind: 'html', name: 'report.html', mime: 'text/html' }
  await flushPromises()
  const frame = wrapper.get('iframe')
  expect(frame.attributes('sandbox')).toBe('allow-scripts')
  expect(frame.attributes('srcdoc')).toContain('Content-Security-Policy')
  expect(frame.attributes('srcdoc')).toContain('<p>Report</p>')
  expect(wrapper.text()).toContain('The file changed')
  expect(create).not.toHaveBeenCalled()
  wrapper.unmount()
})

it.each([true, false])('distinguishes failed remote reads from missing copies (stored=%s)', async (stored) => {
  const { wrapper, load, open } = setup()
  await flushPromises()
  load.mockRejectedValueOnce(new Error('[unavailable] Connection lost'))
  open.value.other = { ...open.value.other, ...{ stored } }
  await wrapper.setProps({ session: createSessionState('other', { remote: true, deviceName: 'Workstation' }) })
  await flushPromises()
  expect(wrapper.text()).toContain(stored ? 'Connection lost' : 'Open the file on Workstation.')
  expect(wrapper.text()).not.toContain('too large')
  wrapper.unmount()
})
