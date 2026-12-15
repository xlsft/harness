// @vitest-environment happy-dom
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import AppExternalLink from '~/components/app/ExternalLink.vue'

const platform = vi.hoisted(() => ({ isDesktop: vi.fn(), openExternal: vi.fn() }))
vi.mock('~~/modules/platform/desktop', () => platform)
enableAutoUnmount(afterEach)
afterEach(() => vi.clearAllMocks())

const href = 'https://docs.example.org/guide'
it.each([{}, { ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }])('keeps browser and desktop destinations for %j', (modifiers) => {
  const wrapper = mount(AppExternalLink, {
    props: { href },
    slots: { default: 'Read guide' },
    global: { stubs: { UiIcon: true } }
  })
  const link = wrapper.get('a')
  expect(link.text()).toBe('Read guide')
  expect(link.attributes()).toMatchObject({ href, target: '_blank', rel: 'noopener noreferrer' })
  const handled = vi.fn()
  link.element.addEventListener('click', (event) => {
    handled(event.defaultPrevented)
    event.preventDefault()
  })
  const click = () => link.element.dispatchEvent(new MouseEvent('click', { ...modifiers, cancelable: true }))
  platform.isDesktop.mockReturnValue(false)
  click()
  expect(handled).toHaveBeenLastCalledWith(false)
  expect(platform.openExternal).not.toHaveBeenCalled()
  platform.isDesktop.mockReturnValue(true)
  click()
  expect(handled).toHaveBeenLastCalledWith(true)
  expect(platform.openExternal).toHaveBeenCalledExactlyOnceWith(href)
})
