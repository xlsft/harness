// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { computed, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Actions from '~/components/transcript/message/Actions.vue'
import { tt } from '~~/modules/locales/runtime'

afterEach(() => vi.unstubAllGlobals())

it('protects the clipboard when a message only contains files', async () => {
  vi.stubGlobal('useNow', () => ref(0))
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('tt', tt)
  const wrapper = mount(Actions, {
    props: { delivery: 'read', at: 0, visible: true, readOnly: false, busy: false, emptyText: true },
    global: { stubs: { UiIcon: true, UiIconButton: { template: '<button />' } } }
  })
  const copy = wrapper.get('button[data-action="copy"]')
  expect(copy.attributes('disabled')).toBeDefined()
  expect(copy.element.parentElement!.title).toBe('No text to copy')
  await copy.trigger('click')
  expect(wrapper.emitted('copy')).toBeUndefined()
  await wrapper.setProps({ emptyText: false })
  await copy.trigger('click')
  expect(wrapper.emitted('copy')).toHaveLength(1)
  wrapper.unmount()
})
