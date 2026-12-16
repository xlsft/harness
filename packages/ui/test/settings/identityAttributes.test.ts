// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { computed } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Attributes from '~/components/settings/identity/Attributes.vue'
import UiField from '~~/modules/ui/components/form/field/Field.vue'
import { tt } from '~~/modules/locales/runtime'

afterEach(() => vi.unstubAllGlobals())

it.each([
  [undefined, ['uid', 'mail', 'cn'], ['username', 'email', 'name']],
  ['oidc', ['email', 'name', 'preferred_username', 'groups'], ['email', 'name', 'username', 'groups']],
  ['saml', ['email', 'displayName', 'username', 'groups'], ['email', 'name', 'username', 'groups']]
] as const)('edits the correct attribute for %s without applying placeholder values', async (protocol, placeholders, keys) => {
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('tt', tt)
  const wrapper = mount(Attributes, {
    props: { protocol, username: '', email: '', name: '', groups: '' },
    global: { components: { UiField }, stubs: { UiIcon: true } }
  })
  const inputs = wrapper.findAll('input')
  expect(inputs.map(input => input.attributes('placeholder'))).toEqual(placeholders)
  for (const [index, key] of keys.entries()) {
    expect(inputs[index]!.element.value).toBe('')
    await inputs[index]!.setValue('field-' + index)
    expect(wrapper.emitted('update:' + key)).toEqual([['field-' + index]])
  }
  await wrapper.setProps({ readonly: true })
  expect(inputs.every(input => input.element.disabled)).toBe(true)
  wrapper.unmount()
})
