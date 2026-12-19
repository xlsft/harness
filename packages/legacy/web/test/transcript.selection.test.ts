// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Selection from '~/components/transcript/message/Selection.vue'
import { tt } from '~~/modules/locales/runtime'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it.each([true, false])('clips selection highlights to the menu with side chat enabled %s', async (enabled) => {
  vi.useFakeTimers()
  for (const [name, value] of Object.entries({ computed, onBeforeUnmount, onMounted, ref, watch })) vi.stubGlobal(name, value)
  vi.stubGlobal('useSessionStore', () => ({ current: { meta: { unsupported: enabled ? [] : ['side_chat'] } } }))
  vi.stubGlobal('useQuoteRequests', () => ({ replyWith: vi.fn(), startSideChat: vi.fn() }))
  const root = document.createElement('p')
  root.textContent = 'Selected text'
  document.body.append(root)
  const range = document.createRange()
  range.selectNodeContents(root)
  vi.spyOn(range, 'getBoundingClientRect').mockReturnValue(new DOMRect(60, 80, 120, 20))
  const selection = window.getSelection()!
  selection.addRange(range)
  const wrapper = mount(Selection, { props: { root }, global: { mocks: { tt }, stubs: { teleport: true } } })
  try {
    document.dispatchEvent(new MouseEvent('mouseup'))
    vi.runOnlyPendingTimers()
    await nextTick()
    const menu = wrapper.get('[role="menu"]')
    expect(menu.classes()).toContain('overflow-hidden')
    const items = menu.findAll('[role="menuitem"]')
    expect(items).toHaveLength(enabled ? 2 : 1)
    for (const item of items) expect(item.classes()).toContain('focus-visible:-outline-offset-2!')
  } finally {
    wrapper.unmount()
    selection.removeAllRanges()
    root.remove()
  }
})
