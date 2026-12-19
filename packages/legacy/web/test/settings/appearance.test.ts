// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Frame from '~/components/settings/appearance/Frame.vue'
import { useAppearance } from '~/composables/settings/useAppearance'
import { APPEARANCE_KEY, DEFAULT_FONTS, themeVars } from '~/themes'
import { tt } from '~~/modules/locales/runtime'
import UiInput from '~~/modules/ui/components/form/input/Input.vue'

enableAutoUnmount(afterEach)
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.clear()
})

function setup() {
  const settings = useAppearance()
  settings.setSizes({ codeFont: '', terminalFont: '' })
  const add = vi.fn()
  vi.stubGlobal('tt', tt)
  vi.stubGlobal('useToast', () => ({ add }))
  vi.stubGlobal('useScreenReader', () => ({ enabled: ref(false), set: vi.fn() }))
  const scroll = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {})
  const wrapper = mount(Frame, {
    global: {
      mocks: { tt },
      components: { UiInput },
      stubs: {
        SettingsProviderRemove: {
          props: ['target', 'remove'],
          template: '<button class="confirm" @click="remove">{{ target }}</button>'
        },
        UiSettingsRow: { template: '<div><slot /></div>' },
        SettingsAppearanceCode: { props: ['font'], template: '<code>{{ font }}</code>' },
        UiSettingsSelect: true, UiButton: true, UiIcon: true, UiSettingsToggle: true, SettingsAppearanceTheme: true
      }
    }
  })
  return { wrapper, settings, scroll, add }
}

it('commits both font controls on change and uses the same family list for previews and the document', async () => {
  const { wrapper, settings, scroll } = setup()
  await flushPromises()
  expect(scroll).toHaveBeenCalledTimes(2)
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
  const picker = wrapper.get<HTMLInputElement>('input[type=file]')
  async function pick(text: string) {
    Object.defineProperty(picker.element, 'files', { configurable: true, value: [new File([text], 'Sample.json')] })
    await picker.trigger('change')
    await flushPromises()
  }
  await pick('{"type":"dark","colors":{"editor.background":"#111111"}}')
  expect(settings.theme.value.name).toBe('Sample')
  expect(add).toHaveBeenCalledWith(expect.objectContaining({ color: 'neutral' }))
  await pick('{}')
  expect(add).toHaveBeenLastCalledWith(expect.objectContaining({ color: 'error' }))
  expect(settings.theme.value.name).toBe('Sample')
  await wrapper.get('[aria-label="Remove Sample"]').trigger('click')
  expect(settings.theme.value.name).toBe('Sample')
  expect(wrapper.get('.confirm').text()).toBe('Sample')
  await wrapper.get('.confirm').trigger('click')
  expect(settings.theme.value.name).not.toBe('Sample')
})
