// @vitest-environment happy-dom
import { create } from '@bufbuild/protobuf'
import { mount } from '@vue/test-utils'
import { computed } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import SettingsSignIn from '~/components/settings/connections/SignIn.vue'
import { ProviderOptionFieldSchema } from '~/gen/harness/library/v1/tracker_connections_pb'
import { TrackerAuthMethod, type SignInForm } from '~/lib/issues/types'
import { tt } from '~~/modules/locales/runtime'
import UiInput from '../modules/ui/components/form/input/Input.vue'

afterEach(() => vi.unstubAllGlobals())

it('edits provider options without replacing sibling values or a saved connection secret', async () => {
  vi.stubGlobal('tt', tt)
  vi.stubGlobal('computed', computed)
  const form: SignInForm = {
    id: 'work', baseUrl: '', auth: TrackerAuthMethod.PASSWORD, login: '', secret: '',
    oauthClientId: '', oauthClientSecret: '', options: { region: 'us' }
  }
  const wrapper = mount(SettingsSignIn, {
    props: {
      modelValue: form,
      spec: {
        authMethods: [TrackerAuthMethod.PASSWORD], authHints: [], baseUrlPlaceholder: '', defaultBaseUrl: '',
        optionFields: [create(ProviderOptionFieldSchema, { key: 'project', label: 'Project' })]
      }
    },
    global: { mocks: { tt }, components: { UiInput }, stubs: { UiSelect: true, UiIcon: true } }
  })
  expect(wrapper.get('input[type=password]').attributes()).toMatchObject({
    autocomplete: 'new-password',
    placeholder: 'Leave empty to keep the stored one'
  })
  await wrapper.get('input[aria-label=Project]').setValue('docs')
  expect(form.options).toEqual({ project: 'docs', region: 'us' })
  expect(form.secret).toBe('')
})
