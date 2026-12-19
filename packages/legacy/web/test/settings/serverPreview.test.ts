// @vitest-environment happy-dom
import { create } from '@bufbuild/protobuf'
import { mount } from '@vue/test-utils'
import { computed, nextTick, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { tt } from '~~/modules/locales/runtime'
import UiLevelSlider from '~~/modules/ui/components/form/level-slider/LevelSlider.vue'
import AppBrand from '~/components/app/Brand.vue'
import Frame from '~/components/settings/server/Frame.vue'
import Preview from '~/components/settings/server/Preview.vue'
import { ServerBrandingSchema } from '~/gen/harness/auth/v1/directory_pb'

afterEach(() => vi.unstubAllGlobals())

it('previews both sizes per theme with an adjustable divider and inert navigation', async () => {
  for (const [key, value] of Object.entries({ tt, computed, ref, useBrandingStore: () => ({}) })) vi.stubGlobal(key, value)
  const draft = create(ServerBrandingSchema, {
    logoHeight: 18, darkShortLogo: 'ds', darkLongLogo: 'dl', lightShortLogo: 'ls', lightLongLogo: 'll'
  })
  const wrapper = mount(Preview, {
    props: { draft },
    global: { components: { AppBrand }, mocks: { tt }, stubs: { UiTabs: true, UiIcon: true, UiMark: true, UiWordmark: true } }
  })
  const divider = wrapper.get('[role=separator]')
  await divider.trigger('keydown', { key: 'Home' })
  expect(divider.attributes('aria-valuenow')).toBe('120')
  await divider.trigger('keydown', { key: 'End' })
  expect(divider.attributes('aria-valuenow')).toBe('340')
  expect(wrapper.get('[inert]').find('a, button').exists()).toBe(false)
  const tabs = wrapper.getComponent('ui-tabs-stub')
  for (const mode of ['dark', 'light']) {
    tabs.vm.$emit('update:modelValue', mode)
    await nextTick()
    expect(wrapper.findAll('img').map(image => image.element.style.height)).toEqual(['18px', '18px'])
    expect(wrapper.findAll('img').map(image => image.attributes('src'))).toEqual(mode === 'dark' ? ['dl', 'ds'] : ['ll', 'ls'])
  }
  wrapper.unmount()
})

it('marks missing logos explicitly and resets the four independent slots', async () => {
  const identity = create(ServerBrandingSchema, { darkShortLogo: 'dark', lightShortLogo: 'light' })
  for (const [key, value] of Object.entries({ tt, computed, ref, watch, useBrandingStore: () => ({ identity }) })) vi.stubGlobal(key, value)
  const wrapper = mount(Frame, {
    global: {
      components: { UiLevelSlider },
      mocks: { tt },
      stubs: {
        UiSettingsSection: { template: '<section><slot /></section>' }, UiButton: { template: '<button><slot /></button>' },
        UiIconButton: true, UiIcon: true, UiField: true, SettingsThemes: true, SettingsServerPreview: { props: ['draft'], template: '<div class="preview" />' }, SettingsLoader: true
      }
    }
  })
  const height = wrapper.get<HTMLInputElement>('input[type=range]')
  expect(height.attributes('aria-valuetext')).toBe('16 px')
  await height.setValue('6')
  expect(wrapper.getComponent('.preview').props('draft').logoHeight).toBe(18)
  expect(identity.logoHeight).toBe(0)
  expect(wrapper.findAll('input[type=file]')).toHaveLength(4)
  expect(wrapper.findAll('[aria-label="No logo selected"]')).toHaveLength(2)
  expect(wrapper.findAll('img')).toHaveLength(2)
  await wrapper.findAll('button').find(button => button.text() === 'Restore defaults')!.trigger('click')
  expect(wrapper.findAll('[aria-label="No logo selected"]')).toHaveLength(4)
  expect(wrapper.getComponent('.preview').props('draft').logoHeight).toBe(16)
  expect(identity.darkShortLogo).toBe('dark')
  wrapper.unmount()
})
