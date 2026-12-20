// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { computed } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import UiIcon from '../../element/icon/Icon.vue'
import UiMonogram from './Monogram.vue'

afterEach(() => vi.unstubAllGlobals())

it('uses bundled masks and color images before the icon fallback', async () => {
  const tile = mount(UiMonogram, { props: { text: 'openai', icon: 'clock' }, global: { components: { UiIcon } } })
  expect(tile.attributes('aria-hidden')).toBe('true')
  expect(tile.get('.bg-current').attributes('style')).toContain('data:image/svg+xml,')
  expect(tile.find('svg').exists()).toBe(false)
  await tile.setProps({ text: 'claude', dim: true })
  expect(tile.get('img').attributes('src')).toMatch(/^data:image\/svg\+xml,%3Csvg/)
  expect(tile.get('img').attributes('alt')).toBe('')
  expect(tile.classes()).toContain('opacity-60')
  tile.unmount()
})

it.each(['BR', 'VX', 'FD'])('renders the cloud preset %s as a bundled logo', (text) => {
  const tile = mount(UiMonogram, { props: { text, icon: 'box' }, global: { components: { UiIcon } } })
  expect(tile.get('img').attributes('src')).toMatch(/^data:image\/svg\+xml,%3Csvg/)
  expect(tile.findComponent(UiIcon).exists()).toBe(false)
  tile.unmount()
})

it('uses the supplied icon or two text characters for unknown and inherited keys', async () => {
  vi.stubGlobal('computed', computed)
  const tile = mount(UiMonogram, { props: { icon: 'clock', dim: true }, global: { components: { UiIcon } } })
  expect(tile.getComponent(UiIcon).props('name')).toBe('clock')
  expect(tile.classes()).toContain('text-dimmed')
  expect(tile.classes()).not.toContain('opacity-60')
  await tile.setProps({ icon: undefined, text: 'constructor' })
  expect(tile.text()).toBe('co')
  await tile.setProps({ text: 'https://example.invalid/logo.svg' })
  expect(tile.text()).toBe('ht')
  expect(tile.find('img').exists()).toBe(false)
  tile.unmount()
})
