// @vitest-environment happy-dom
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { markRaw, onMounted, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SettingsSessionsTools from '~/components/settings/sessions/Tools.vue'
import { usePreferencesStore } from '~/stores/preferences.store'
import { useSessionStore } from '~/stores/session.store'
import { tt } from '~~/modules/locales/runtime'
import { MockTransport } from '~~/modules/rpc/runtime/mock'
import UiSettingsRow from '../modules/ui/components/layout/settings-row/SettingsRow.vue'
import UiSettingsSection from '../modules/ui/components/layout/settings-section/SettingsSection.vue'
import UiNotice from '../modules/ui/components/feedback/notice/Notice.vue'
import UiToggle from '../modules/ui/components/form/toggle/Toggle.vue'

describe('session editor and language tools', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    for (const [name, value] of Object.entries({ tt, usePreferencesStore, onMounted, ref })) vi.stubGlobal(name, value)
    useSessionStore().transport = markRaw(new MockTransport({ tick: 0 }))
  })

  afterEach(() => vi.unstubAllGlobals())

  const render = () => mount(SettingsSessionsTools, {
    global: { components: { UiSettingsSection, UiSettingsRow, UiToggle, UiNotice }, stubs: { UiIconButton: true } }
  })

  it('loads both sections once and submits only the selected key', async () => {
    const preferences = usePreferencesStore()
    const read = vi.spyOn(preferences, 'read')
    const update = vi.spyOn(preferences, 'update')
    const wrapper = render()
    await flushPromises()
    expect(read).toHaveBeenCalledOnce()
    expect(wrapper.findAll('section')).toHaveLength(2)
    expect(wrapper.findAll('[role=switch]')).toHaveLength(5)
    await wrapper.get('[aria-label="Review every edit first"]').trigger('click')
    await flushPromises()
    expect(update).toHaveBeenCalledWith({ ideReviewAllEdits: true })
    expect((await preferences.read()).ideReviewAllEdits).toBe(true)
    wrapper.unmount()
  })

  it('keeps pending changes independent and rolls back only the rejected toggle', async () => {
    const pending = Promise.withResolvers<never>()
    vi.spyOn(usePreferencesStore(), 'update').mockReturnValueOnce(pending.promise)
    const wrapper = render()
    await flushPromises()
    const tool = wrapper.get('[aria-label="Language server tool"]')
    const diagnostics = wrapper.get('[aria-label="Errors after edits"]')
    await tool.trigger('click')
    expect(tool.attributes('disabled')).toBeDefined()
    await diagnostics.trigger('click')
    await flushPromises()
    expect(tool.attributes('aria-checked')).toBe('false')
    pending.reject(new Error('[invalid_argument] Not saved'))
    await flushPromises()
    expect(tool.attributes('aria-checked')).toBe('true')
    expect(diagnostics.attributes('aria-checked')).toBe('false')
    expect(wrapper.get('[role=alert]').text()).toBe('Not saved')
    wrapper.unmount()
  })
})
