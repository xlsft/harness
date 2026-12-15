// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { computed } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Registration from '~/components/settings/hosts/Registration.vue'
import { tt } from '~~/modules/locales/runtime'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'
import UiInput from '~~/modules/ui/components/form/input/Input.vue'

afterEach(() => vi.unstubAllGlobals())

it('keeps the draft with the creator and respects both name and audience validation', async () => {
  vi.stubGlobal('computed', computed)
  const row = mount(Registration, {
    props: { name: ' ', maxSessions: '4', placeholder: 'build-box', limitLabel: 'Sessions at once' },
    slots: { audience: '<label>Group</label>', config: '<label>Image</label>' },
    global: { mocks: { tt }, components: { UiButton, UiInput } }
  })
  const [add, close] = row.findAll('button')
  expect(row.findAll('label').map(item => item.text())).toEqual(['Name', 'Group', 'Sessions at once', 'Image'])
  expect(add!.element.disabled).toBe(true)
  await row.get('input[placeholder="build-box"]').setValue('server')
  expect(row.emitted('update:name')).toEqual([['server']])
  await row.setProps({ name: 'server', disabled: true })
  expect(add!.element.disabled).toBe(true)
  await row.setProps({ disabled: false })
  await row.get('input[type="number"]').setValue('')
  expect(row.emitted('update:maxSessions')).toEqual([['']])
  await add!.trigger('click')
  await close!.trigger('click')
  expect(row.emitted('add')).toEqual([[]])
  expect(row.emitted('close')).toEqual([[]])
  row.unmount()
})
