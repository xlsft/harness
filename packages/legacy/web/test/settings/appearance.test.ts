// @vitest-environment happy-dom
import SettingsScope from '~/components/settings/Scope.vue'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { create } from '@bufbuild/protobuf'
import { ServerBrandingSchema } from '~/gen/harness/auth/v1/directory_pb'
import SettingsThemes from '~/components/settings/Themes.vue'
import { ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Frame from '~/components/settings/appearance/Frame.vue'
import { applyServerThemes, useAppearance } from '~/composables/settings/useAppearance'
import { APPEARANCE_KEY, DEFAULT_FONTS, themeVars } from '~/themes'
import { tt } from '~~/modules/locales/runtime'
import UiInput from '~~/modules/ui/components/form/input/Input.vue'

enableAutoUnmount(afterEach)
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  applyServerThemes()
  localStorage.clear()
})

function setup(permissions: string[] = []) {
  const settings = useAppearance()
  settings.setSizes({ codeFont: '', terminalFont: '' })
  const add = vi.fn()
  vi.stubGlobal('tt', tt)
  vi.stubGlobal('useAccess', () => ({ can: (permission: string) => permissions.includes(permission) }))
  vi.stubGlobal('useToast', () => ({ add }))
  vi.stubGlobal('useScreenReader', () => ({ enabled: ref(false), set: vi.fn() }))
  const wrapper = mount(Frame, {
    global: {
      mocks: { tt },
      components: { SettingsScope, UiInput, SettingsThemes },
      stubs: {
        UiTabs: true, SettingsServerFrame: true, SettingsAppearanceTranscript: true,
        SettingsProviderRemove: {
          props: ['target', 'remove'],
          template: '<button class="confirm" @click="remove">{{ target }}</button>'
        },
        UiSettingsRow: { template: '<div><slot /></div>' },
        SettingsAppearanceCode: { props: ['font'], template: '<code>{{ font }}</code>' },
        UiSettingsSelect: true, UiButton: { template: '<button><slot /></button>' },
        UiIconButton: true, UiModal: { template: '<dialog open><slot /></dialog>' }, UiIcon: true, UiSettingsToggle: true, SettingsAppearanceTheme: true
      }
    }
  })
  return { wrapper, settings, add }
}

it('commits both font controls on change and uses the same family list for previews and the document', async () => {
  const { wrapper, settings } = setup()
  await flushPromises()
  expect(wrapper.findAll('[aria-checked=true]')).toHaveLength(2)
  const code = wrapper.get<HTMLInputElement>('[aria-label="Code font"]')
  code.element.value = 'Custom Mono'
  await code.trigger('input')
  expect(settings.appearance.value.codeFont).toBe('')
  await code.trigger('change')
  const terminal = wrapper.get<HTMLInputElement>('[aria-label="Terminal font"]')
  await terminal.setValue('Mono A, Mono B')
  const { codeFont, terminalFont } = settings.appearance.value
  expect(JSON.parse(localStorage.getItem(APPEARANCE_KEY)!)).toMatchObject({ codeFont: 'Custom Mono', terminalFont: 'Mono A, Mono B' })
  const vars = themeVars(settings.theme.value, { mono: codeFont, terminal: terminalFont })
  expect(vars['--font-terminal']).toMatch(/^Mono A, Mono B, /)
  expect(vars['--font-mono']).toBe(`'Custom Mono', ${settings.theme.value.fonts?.mono ?? DEFAULT_FONTS.mono}`)
  expect(wrapper.findAll('code').map(item => item.text())).toContain(vars['--font-mono'])
  settings.setSizes({ codeFont: 'External change' })
  await flushPromises()
  expect(code.element.value).toBe('External change')
})

it('imports a theme by file name and leaves it selected after a rejected file', async () => {
  const { wrapper, settings, add } = setup()
  async function pick(text: string) {
    await wrapper.findAll('button').find(item => item.text() === 'Add theme')!.trigger('click')
    await wrapper.findAll('button').find(item => item.text().includes('Import VS Code'))!.trigger('click')
    const picker = wrapper.get<HTMLInputElement>('input[type=file]')
    Object.defineProperty(picker.element, 'files', { configurable: true, value: [new File([text], 'Sample.json')] })
    await picker.trigger('change')
    await flushPromises()
  }
  await pick('{"type":"dark","colors":{"editor.background":"#111111"}}')
  expect(settings.theme.value.name).toBe('Sample')
  expect(add).toHaveBeenCalledWith(expect.objectContaining({ color: 'neutral' }))
  await pick('{}')
  expect(wrapper.get('[role=alert]').text()).toContain('valid theme')
  wrapper.getComponent('dialog').vm.$emit('dismiss')
  await flushPromises()
  expect(settings.theme.value.name).toBe('Sample')
  await wrapper.get('[aria-label="Remove Sample"]').trigger('click')
  expect(settings.theme.value.name).toBe('Sample')
  expect(wrapper.get('.confirm').text()).toBe('Sample')
  await wrapper.get('.confirm').trigger('click')
  expect(settings.theme.value.name).not.toBe('Sample')
})

it('keeps server imports in the draft, follows published defaults and preserves personal choices', async () => {
  const { wrapper, settings } = setup()
  const draft = ref(create(ServerBrandingSchema))
  const editor = mount(SettingsThemes, {
    props: { title: 'Themes', branding: draft.value },
    global: {
      mocks: { tt },
      stubs: {
        UiButton: { template: '<button><slot /></button>' },
        UiModal: { template: '<dialog open><slot /></dialog>' },
        UiIconButton: true, UiIcon: true, SettingsAppearanceTheme: true, SettingsProviderRemove: true
      }
    }
  })
  await flushPromises()
  const row = editor.get<HTMLElement>('[aria-label="Dark theme"]')
  row.element.scrollLeft = 120
  const card = row.findAll('[role=radio]')[1]!
  await card.trigger('click')
  expect(card.attributes('aria-checked')).toBe('true')
  expect(row.element.scrollLeft).toBe(120)
  await editor.findAll('button').find(item => item.text() === 'Add theme')!.trigger('click')
  await editor.findAll('button').find(item => item.text().includes('Upload theme JSON'))!.trigger('click')
  const picker = editor.get<HTMLInputElement>('input[type=file]')
  const file = new File(['{"name":"Night","kind":"dark","tokens":{"ground":"#123456"}}'], 'theme.json')
  Object.defineProperty(picker.element, 'files', { value: [file] })
  await picker.trigger('change')
  await flushPromises()
  expect(draft.value.customThemes).toHaveLength(1)
  expect(editor.text()).toContain('Night')
  expect(wrapper.text()).not.toContain('Night')
  applyServerThemes(draft.value)
  await flushPromises()
  expect(settings.theme.value.tokens.ground).toBe('#123456')
  expect(wrapper.text()).toContain('Night')
  expect(wrapper.find('[aria-label="Remove Night"]').exists()).toBe(false)
  settings.setTheme('dark', 'macos-dark')
  applyServerThemes(draft.value)
  expect(settings.theme.value.id).toBe('macos-dark')
  settings.setTheme('dark', '')
  expect(settings.theme.value.name).toBe('Night')
  applyServerThemes()
  expect(settings.theme.value.name).not.toBe('Night')
})

it('shows personal settings alone without administrative permissions', () => {
  const { wrapper } = setup()
  expect(wrapper.find('ui-tabs-stub').exists()).toBe(false)
  expect(wrapper.find('settings-server-frame-stub').exists()).toBe(false)
  expect(wrapper.find('settings-appearance-transcript-stub').exists()).toBe(true)
})

it.each([
  [['branding.write'], true, false],
  [['policy.documents'], false, true],
  [['branding.write', 'policy.documents'], true, true]
] as const)('gates server appearance and transcript controls separately for %j', async (permissions, branding, transcript) => {
  const { wrapper } = setup([...permissions])
  wrapper.getComponent('ui-tabs-stub').vm.$emit('update:modelValue', 'server')
  await flushPromises()
  expect(wrapper.find('settings-server-frame-stub').exists()).toBe(branding)
  expect(wrapper.find('settings-appearance-transcript-stub').exists()).toBe(transcript)
})
