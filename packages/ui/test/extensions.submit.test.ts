// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { computed, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import ExtensionsAdd from '~/components/extensions/Add.vue'
import ExtensionsMcpForm from '~/components/extensions/McpForm.vue'
import { tt } from '~~/modules/locales/runtime'
import UiInput from '../modules/ui/components/form/input/Input.vue'

afterEach(() => vi.unstubAllGlobals())

function setup(store: object) {
  for (const [name, value] of Object.entries({ tt, computed, ref, watch, useExtensionsStore: () => store })) {
    vi.stubGlobal(name, value)
  }
  return {
    mocks: { tt },
    components: { UiInput },
    stubs: {
      ExtensionsSheet: { template: '<div><slot /></div>' },
      ExtensionsMcpForm: true,
      UiButton: true, UiIcon: true, UiToggle: true, UiSelect: true,
      UiNotice: { template: '<div role="alert"><slot /></div>' }
    }
  }
}

it('validates the plugin source and allows another installation attempt only after failure', async () => {
  const request = Promise.withResolvers<never>()
  const installPlugin = vi.fn().mockReturnValueOnce(request.promise).mockResolvedValueOnce({ id: 'example' })
  const wrapper = mount(ExtensionsAdd, {
    props: { mode: 'install', cwd: '/project', folders: [], trusted: false, option: null, canManageOrg: false },
    global: setup({ installPlugin })
  })
  const form = wrapper.get('form')
  await form.trigger('submit')
  expect(installPlugin).not.toHaveBeenCalled()
  await wrapper.get('input').setValue(' owner/repo ')
  await form.trigger('submit')
  await form.trigger('submit')
  expect(installPlugin).toHaveBeenCalledExactlyOnceWith('owner/repo', '/project')
  request.reject(new Error('[unavailable] Offline'))
  await flushPromises()
  expect(wrapper.get('[role=alert]').text()).toBe('Offline')
  await form.trigger('submit')
  await flushPromises()
  expect(installPlugin).toHaveBeenCalledTimes(2)
  expect(wrapper.emitted('done')).toHaveLength(1)
  expect(wrapper.find('[role=alert]').exists()).toBe(false)
  wrapper.unmount()
})

it('creates one connector when two submit events arrive before the server responds', async () => {
  const request = Promise.withResolvers<undefined>()
  const createServer = vi.fn(() => request.promise)
  const wrapper = mount(ExtensionsMcpForm, {
    props: { entry: null, canManageOrg: false },
    global: setup({ createServer })
  })
  await wrapper.get('input').setValue('Files')
  await wrapper.get('input[placeholder=npx]').setValue('files-server')
  await wrapper.get('form').trigger('submit')
  await wrapper.get('form').trigger('submit')
  expect(createServer).toHaveBeenCalledOnce()
  request.resolve(undefined)
  await flushPromises()
  expect(wrapper.emitted('saved')).toHaveLength(1)
  wrapper.unmount()
})
