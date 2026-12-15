// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { computed, reactive, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Config from '~/components/settings/hosts/Config.vue'
import { runnerConfigFromForm, runnerForm } from '~/lib/hosts/types'
import { tt } from '~~/modules/locales/runtime'
import UiInput from '~~/modules/ui/components/form/input/Input.vue'
import UiSelect from '~~/modules/ui/components/form/select/Select.vue'
import UiTextarea from '~~/modules/ui/components/form/textarea/Textarea.vue'

afterEach(() => vi.unstubAllGlobals())

it('binds runner limits to their original units without filling empty defaults', async () => {
  for (const [name, value] of Object.entries({ computed, ref, watch, tt })) vi.stubGlobal(name, value)
  const form = reactive(runnerForm(null))
  const wrapper = mount(Config, {
    props: { modelValue: form },
    global: {
      mocks: { tt },
      components: { UiInput, UiSelect, UiTextarea },
      stubs: { UiIcon: true, UiToggle: true, UPopover: { template: '<slot />' } }
    }
  })
  const inputs = wrapper.findAll('input[type="number"]')
  expect(inputs.map(input => input.attributes('min'))).toEqual(['0.1', '0.125', '1', '64', '1', '0.2', '0.125'])
  expect(inputs[0]!.attributes('step')).toBe('0.5')
  for (const [index, value] of ['1.5', '2', '3', '256', '5', '6', '7'].entries()) await inputs[index]!.setValue(value)
  expect(form).toMatchObject({ cpus: '1.5', memoryGiB: '2', diskGiB: '3', pids: '256', idleMinutes: '5', lifetimeHours: '6', cacheGiB: '7' })
  await inputs[0]!.setValue('')
  expect(runnerConfigFromForm(form)).toMatchObject({ cpuMillis: 0, idleTimeoutSeconds: 300 })
  expect(wrapper.text()).toContain('The engine\'s default (runc)')
  wrapper.unmount()
})
