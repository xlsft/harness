// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { usePreviewServers } from '~/composables/usePreviewServers'
import type { BrowserApi, PreviewServerVM } from '~/lib/browser/types'

const browser = vi.hoisted(() => ({
  previewServers: vi.fn<BrowserApi['previewServers']>(),
  previewLogs: vi.fn<BrowserApi['previewLogs']>(),
  stopPreview: vi.fn<BrowserApi['stopPreview']>()
}))
vi.mock('~/stores/browser.store', () => ({ useBrowserStore: () => browser }))

const server: PreviewServerVM = {
  id: 'dev', name: 'dev', commandLine: 'vite', port: 3000, url: '', status: 'running', exitCode: 0
}

function pane() {
  const session = ref('one')
  let preview!: ReturnType<typeof usePreviewServers>
  const wrapper = mount(defineComponent({
    setup() {
      preview = usePreviewServers(() => session.value)
      return () => null
    }
  }))
  return { session, preview, wrapper }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  browser.previewServers.mockResolvedValue([server, { ...server, id: 'old', status: 'stopped' }])
  browser.previewLogs.mockResolvedValue(['ok'])
})
afterEach(() => {
  vi.useRealTimers()
  vi.resetAllMocks()
})

describe('preview server polling', () => {
  it('keeps the last server list across transient failures and stops polling on unmount', async () => {
    const { preview, wrapper } = pane()
    await flushPromises()
    expect(preview.shown.value).toEqual([server])
    preview.toggleLogs(server.id)
    await flushPromises()
    expect(preview.lines.value).toEqual(['ok'])
    browser.previewServers.mockRejectedValueOnce(new Error('offline'))
    await vi.advanceTimersByTimeAsync(3000)
    expect(preview.shown.value).toEqual([server])
    expect(browser.previewLogs).toHaveBeenCalledTimes(2)
    wrapper.unmount()
    await vi.advanceTimersByTimeAsync(6000)
    expect(browser.previewServers).toHaveBeenCalledTimes(2)
  })
})
