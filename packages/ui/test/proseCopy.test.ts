// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { computed, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import ProsePre from '~/components/prose/ProsePre.vue'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('reports unavailable clipboard access and resets feedback on retry and disposal', async () => {
  vi.useFakeTimers()
  const add = vi.fn()
  const tt = (text: string) => text
  const writeText = vi.fn()
  for (const [key, value] of Object.entries({
    tt, ref, computed, navigator: {}, highlightCode: () => [], useSessionStore: () => ({}), useToast: () => ({ add })
  })) vi.stubGlobal(key, value)
  const wrapper = mount(ProsePre, {
    props: { code: 'example' },
    global: { mocks: { tt }, stubs: { UiIcon: true } }
  })
  const button = wrapper.get('button')
  const copy = async () => {
    await button.trigger('click')
    await flushPromises()
  }
  await copy()
  expect(button.text()).toBe('Copy')
  expect(add).toHaveBeenCalledWith(expect.objectContaining({ color: 'error' }))
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  await copy()
  expect(writeText).toHaveBeenCalledWith('example')
  expect(button.text()).toBe('Copied')
  await vi.advanceTimersByTimeAsync(1000)
  await copy()
  await vi.advanceTimersByTimeAsync(250)
  expect(button.text()).toBe('Copied')
  await vi.advanceTimersByTimeAsync(950)
  expect(button.text()).toBe('Copy')
  await copy()
  const activeTimers = vi.getTimerCount()
  wrapper.unmount()
  expect(vi.getTimerCount()).toBe(activeTimers - 1)
})
