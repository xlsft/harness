// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { markRaw, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Frame from '~/components/settings/import/Frame.vue'
import { MOCK_IMPORT_SOURCES } from '~~/test/fixtures/import/sources'
import { useSessionStore } from '~/stores/session.store'
import { useConnectionStore } from '~/stores/connection.store'
import { MockTransport } from '~~/test/fixtures/transport'
import { tt } from '~~/modules/locales/runtime'

afterEach(() => vi.unstubAllGlobals())

it('refreshes the mounted catalog and ignores late sources from the previous connection', async () => {
  setActivePinia(createPinia())
  const session = useSessionStore()
  session.transport = markRaw(new MockTransport())
  const previous = { sources: [MOCK_IMPORT_SOURCES[0]!] }
  const current = { sources: [MOCK_IMPORT_SOURCES.at(-1)!] }
  const pending = Promise.withResolvers<typeof previous>()
  const list = vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValue(current)
  const useImportsStore = () => ({ connected: true, list })
  for (const [name, value] of Object.entries({ useImportsStore, useConnectionStore, ref, watch, tt })) vi.stubGlobal(name, value)
  const page = mount(Frame, {
    global: {
      mocks: { tt },
      stubs: { SettingsImportClaude: true, SettingsImportProject: true, SettingsImportSource: true, UiButton: true, UiMonogram: true, UiIcon: true }
    }
  })
  try {
    session.transport = markRaw(new MockTransport())
    await flushPromises()
    expect(page.text()).toContain(current.sources[0]!.name)
    pending.resolve(previous)
    await flushPromises()
    expect(page.text()).not.toContain(previous.sources[0]!.name)
    expect(page.text()).toContain(current.sources[0]!.name)
    await page.get('button').trigger('click')
    expect(page.find('settings-import-source-stub,settings-import-claude-stub,settings-import-project-stub').exists()).toBe(true)
    session.transport = markRaw(new MockTransport())
    await flushPromises()
    expect(page.find('settings-import-source-stub,settings-import-claude-stub,settings-import-project-stub').exists()).toBe(false)
    expect(page.text()).toContain(current.sources[0]!.name)
  } finally {
    page.unmount()
  }
})
