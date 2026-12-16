// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { computed } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import AppExternalLink from '~~/modules/platform/components/AppExternalLink.vue'
import UiMonogram from '~~/modules/ui/components/brand/monogram/Monogram.vue'
import Preset from '~/components/settings/provider/Preset.vue'
import { tt } from '~~/modules/locales/runtime'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'

function setup() {
  vi.stubGlobal('computed', computed)
  return mount(Preset, {
    props: { monogram: 'DM', name: 'Demo', description: 'Team search', connected: false, canConnect: true },
    global: { mocks: { tt }, components: { AppExternalLink, UiMonogram, UiButton }, stubs: { UiIcon: true } }
  })
}

afterEach(() => vi.unstubAllGlobals())

it('allows an additional connection to an already connected provider', async () => {
  const row = setup()
  expect(row.getComponent(UiMonogram).props('dim')).toBe(true)
  expect(row.find('a').exists()).toBe(false)
  expect(row.text()).not.toContain('connected')
  await row.setProps({ connected: true, docsUrl: 'https://example.org/docs' })
  expect(row.getComponent(UiMonogram).props('dim')).toBe(false)
  expect(row.get('a').attributes('href')).toBe('https://example.org/docs')
  expect(row.text()).toContain('connected')
  await row.get('button').trigger('click')
  expect(row.emitted('connect')).toEqual([[]])
  await row.setProps({ canConnect: false })
  expect(row.find('button').exists()).toBe(false)
  expect(row.text()).not.toContain('admins connect it')
})

it('shows the admin restriction even when the provider still has capacity', async () => {
  const row = setup()
  await row.setProps({ adminOnly: true })
  expect(row.find('button').exists()).toBe(false)
  expect(row.text()).toContain('admins connect it')
})
