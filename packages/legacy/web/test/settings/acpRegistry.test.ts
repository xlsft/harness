// @vitest-environment happy-dom
import SettingsProviderRemove from '~/components/settings/provider/Remove.vue'
import SettingsProviderFilter from '~/components/settings/provider/Filter.vue'
import SettingsProviderEntry from '~/components/settings/provider/Entry.vue'
import { create } from '@bufbuild/protobuf'
import { AuthenticateAcpAgentResponseSchema } from '~/gen/harness/agent/v1/acp_pb'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, expect, it, vi } from 'vitest'
import { computed, markRaw, onMounted, reactive, ref } from 'vue'
import UiDisclosureRow from '~~/modules/ui/components/layout/disclosure-row/DisclosureRow.vue'
import UiInput from '~~/modules/ui/components/form/input/Input.vue'
import Acp from '~/components/settings/models/Acp.vue'
import { useAcpStore } from '~/stores/acp.store'
import { useSessionStore } from '~/stores/session.store'
import { tt } from '~~/modules/locales/runtime'
import { MockTransport } from '~~/test/fixtures/transport'

afterEach(() => vi.unstubAllGlobals())

async function mountRegistry(select = true) {
  setActivePinia(createPinia())
  const session = useSessionStore()
  session.transport = markRaw(new MockTransport({ tick: 0 }))
  const useToast = () => ({ add: vi.fn() })
  for (const [name, value] of Object.entries({ computed, onMounted, reactive, ref, tt, useToast, useAcpStore, useSessionStore })) vi.stubGlobal(name, value)
  const wrapper = mount(Acp, {
    global: {
      components: { SettingsProviderRemove, SettingsProviderEntry, SettingsProviderFilter, UiInput, UiDisclosureRow },
      mocks: { tt },
      stubs: { UiModal: { template: '<div role="dialog"><slot /></div>' }, UiButton: { template: '<button><slot /></button>' }, UiMonogram: true, UiIcon: true, UiIconButton: { props: ['label'], template: '<button>{{ label }}</button>' }, UiNotice: { template: '<div role="alert"><slot /></div>' } }
    }
  })
  await flushPromises()
  const click = async (label: string) => {
    await wrapper.findAll('button').find(button => button.text().includes(label))!.trigger('click')
    await flushPromises()
  }
  if (select) await click('Claude Agent')
  return { wrapper, click, session, acp: useAcpStore() }
}

it('uses the session registry for terminal login and subsequent model probe updates', async () => {
  const { wrapper, click, session, acp } = await mountRegistry()
  const authenticate = vi.spyOn(acp, 'authenticateAcpAgent')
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

it('releases failed updates and applies agent changes without reloading the registry', async () => {
  const { wrapper, click, session, acp } = await mountRegistry()
  const refresh = vi.spyOn(session, 'refreshAcpAgents')
  const agent = session.acpAgents.find(item => item.id === 'claude-acp')!
  const update = vi.spyOn(acp, 'updateAgent')
    .mockRejectedValueOnce(new Error('[unavailable] Try later'))
    .mockResolvedValueOnce({ ...agent, updateAvailable: false, installedVersion: agent.latestVersion })
  await click('Update to')
  expect(wrapper.get('[role=alert]').text()).toBe('Try later')
  await click('Update to')
  expect(update).toHaveBeenCalledTimes(2)
  expect(session.acpAgents.find(item => item.id === agent.id)?.installedVersion).toBe(agent.latestVersion)
  await click('Uninstall')
  expect(session.acpAgents.find(item => item.id === agent.id)?.installed).toBe(true)
  await wrapper.get('[aria-label="Confirm name"]').setValue(agent.name)
  await click('Confirm')
  expect(session.acpAgents.find(item => item.id === agent.id)?.installed).toBe(false)
  expect(refresh).not.toHaveBeenCalled()
  await click('Back')
  await click('Refresh')
  expect(refresh).toHaveBeenCalledExactlyOnceWith({ refresh: true })
  expect(wrapper.find('[role=alert]').exists()).toBe(false)
  wrapper.unmount()
})

it('serializes actions per agent until sign-in completes', async () => {
  const { wrapper, click, acp } = await mountRegistry()
  const login = Promise.withResolvers<Awaited<ReturnType<typeof acp.authenticateAcpAgent>>>()
  const authenticate = vi.spyOn(acp, 'authenticateAcpAgent').mockReturnValueOnce(login.promise)
  const uninstall = vi.spyOn(acp, 'uninstallAgent')
  await Promise.all([click('Log in in a terminal'), click('Log in with Claude'), click('Uninstall')])
  expect(authenticate).toHaveBeenCalledOnce()
  expect(uninstall).not.toHaveBeenCalled()
  login.resolve(create(AuthenticateAcpAgentResponseSchema, { authenticated: false, envVars: ['EXAMPLE_KEY'] }))
  await flushPromises()
  expect(wrapper.text()).toContain('EXAMPLE_KEY')
  await click('Uninstall')
  await wrapper.get('[aria-label="Confirm name"]').setValue(wrapper.getComponent(SettingsProviderRemove).props('target'))
  await click('Confirm')
  expect(uninstall).toHaveBeenCalledExactlyOnceWith('claude-acp')
  wrapper.unmount()
})

it('retires pending progress and ignores an old update when reconnecting to the same client', async () => {
  const { wrapper, click, session, acp } = await mountRegistry()
  const agent = session.acpAgents.find(item => item.id === 'claude-acp')!
  const pending = Promise.withResolvers<typeof agent>()
  vi.spyOn(acp, 'updateAgent').mockReturnValueOnce(pending.promise)
  await click('Update to')
  const transport = session.transport
  session.transport = null
  session.transport = transport
  await flushPromises()
  expect(wrapper.text()).toContain('Update to')
  pending.resolve({ ...agent, installedVersion: 'retired' })
  await flushPromises()
  expect(session.acpAgents.find(item => item.id === agent.id)?.installedVersion).toBe(agent.installedVersion)
  wrapper.unmount()
})

it('filters installed and available ACP providers together', async () => {
  const { wrapper } = await mountRegistry(false)
  expect(wrapper.text()).toContain('Gemini CLI')
  await wrapper.get('input').setValue(' GOOSE ')
  expect(wrapper.text()).not.toContain('Gemini CLI')
  expect(wrapper.text().toLowerCase()).toContain('goose')
  expect(wrapper.text()).not.toContain('Claude Agent')
  wrapper.unmount()
})

it('keeps sign-in instructions and verification independent for each installed agent', async () => {
  const { wrapper, session, acp, click } = await mountRegistry()
  const first = session.acpAgents.find(item => item.id === 'claude-acp')!
  const second = { ...first, id: 'second', name: 'Second agent', authMethods: [{ ...first.authMethods[0]!, name: 'Second login' }] }
  session.putAcpAgent(second)
  await flushPromises()
  const earlier = Promise.withResolvers<Awaited<ReturnType<typeof acp.authenticateAcpAgent>>>()
  const authenticate = vi.spyOn(acp, 'authenticateAcpAgent').mockReturnValueOnce(earlier.promise)
    .mockResolvedValueOnce(create(AuthenticateAcpAgentResponseSchema, { authenticated: false, envVars: ['SECOND_KEY'] }))
    .mockResolvedValueOnce(create(AuthenticateAcpAgentResponseSchema, { authenticated: true, envVars: [] }))
  await click('Log in in a terminal')
  await click('Back')
  await click('Second agent')
  await click('Second login')
  earlier.resolve(create(AuthenticateAcpAgentResponseSchema, { authenticated: false, envVars: ['FIRST_KEY'] }))
  await flushPromises()
  expect(wrapper.text()).toContain('SECOND_KEY')
  await click('Back')
  await click('Claude Agent')
  expect(wrapper.text()).toContain('FIRST_KEY')
  await click('Check again')
  expect(authenticate).toHaveBeenLastCalledWith({ agentId: first.id, verify: true })
  expect(wrapper.text()).not.toContain('FIRST_KEY')
  await click('Back')
  await click('Second agent')
  expect(wrapper.text()).toContain('SECOND_KEY')
  wrapper.unmount()
})
