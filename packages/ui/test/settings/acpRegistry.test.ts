// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, expect, it, vi } from 'vitest'
import { computed, markRaw, onMounted, reactive, ref } from 'vue'
import Acp from '~/components/settings/models/Acp.vue'
import { useAcpStore } from '~/stores/acp.store'
import { useSessionStore } from '~/stores/session.store'
import { tt } from '~~/modules/locales/runtime'
import { MockTransport } from '~~/modules/rpc/runtime/mock'

afterEach(() => vi.unstubAllGlobals())

it('uses the session registry for terminal login and subsequent model probe updates', async () => {
  setActivePinia(createPinia())
  const session = useSessionStore()
  session.transport = markRaw(new MockTransport({ tick: 0 }))
  const authenticate = vi.spyOn(useAcpStore(), 'authenticate')
  const useToast = () => ({ add: vi.fn() })
  for (const [name, value] of Object.entries({ computed, onMounted, reactive, ref, tt, useToast, useAcpStore, useSessionStore })) vi.stubGlobal(name, value)
  const wrapper = mount(Acp, {
    global: {
      mocks: { tt },
      stubs: { UiButton: { template: '<button><slot /></button>' }, SettingsMonogram: true, UiIcon: true, UiIconButton: true, UiNotice: true }
    }
  })
  await flushPromises()
  const click = async (label: string) => {
    await wrapper.findAll('button').find(button => button.text().includes(label))!.trigger('click')
    await flushPromises()
  }
  await click('Log in in a terminal')
  expect(wrapper.get('code').text()).toContain('login')
  await click('Check again')
  expect(authenticate.mock.calls).toEqual([[{ agentId: 'claude-acp', methodId: 'claude-terminal' }], [{ agentId: 'claude-acp', verify: true }]])
  expect(wrapper.find('code').exists()).toBe(false)
  const agent = session.acpAgents.find(item => item.id === 'claude-acp')!
  expect(agent.models.length).toBeGreaterThan(0)
  session.putAcpAgent({ ...agent, models: [{ ...agent.models[0]!, name: 'New probe result' }] })
  await flushPromises()
  expect(wrapper.text()).toContain('New probe result')
  wrapper.unmount()
})
