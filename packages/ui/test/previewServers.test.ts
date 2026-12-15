// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, reactive, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { usePreviewServers } from '~/composables/browser/usePreviewServers'
import type { BrowserApi, PreviewServerVM } from '~/lib/browser/types'

const browser = vi.hoisted(() => ({
  previewServers: vi.fn<BrowserApi['previewServers']>(),
  previewLogs: vi.fn<BrowserApi['previewLogs']>(),
  stopPreview: vi.fn<BrowserApi['stopPreview']>()
}))
vi.mock('~/stores/browser.store', () => ({ useBrowserStore: () => browser }))

const connection = reactive({ version: 1 })
vi.mock('~/stores/connection.store', () => ({ useConnectionStore: () => connection }))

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
  connection.version = 1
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

  it('ignores an old list after switching sessions and suspends polling on disconnect', async () => {
    const old = Promise.withResolvers<PreviewServerVM[]>()
    browser.previewServers.mockReturnValueOnce(old.promise)
    const { session, preview, wrapper } = pane()
    await vi.advanceTimersByTimeAsync(3000)
    expect(browser.previewServers).toHaveBeenCalledTimes(1)
    session.value = 'two'
    await flushPromises()
    old.resolve([{ ...server, id: 'old' }])
    await flushPromises()
    expect(preview.shown.value).toEqual([server])
    connection.version = 0
    await vi.advanceTimersByTimeAsync(3000)
    expect(preview.shown.value).toEqual([])
    expect(browser.previewServers).toHaveBeenCalledTimes(2)
    connection.version = 2
    await flushPromises()
    expect(preview.shown.value).toEqual([server])
    wrapper.unmount()
  })

  it('discards results across filter changes, even when the same filter is selected again', async () => {
    const { preview, wrapper } = pane()
    await flushPromises()
    const old = Promise.withResolvers<string[]>()
    browser.previewLogs.mockReturnValueOnce(old.promise).mockResolvedValueOnce(['error'])
    preview.toggleLogs(server.id)
    preview.errorsOnly.value = true
    await flushPromises()
    expect(preview.lines.value).toEqual(['error'])
    preview.errorsOnly.value = false
    expect(preview.lines.value).toEqual([])
    await flushPromises()
    old.resolve(['stale'])
    await flushPromises()
    expect(preview.lines.value).toEqual(['ok'])
    wrapper.unmount()
  })

  it('clears old logs on server changes and ignores late failures after closing', async () => {
    const { preview, wrapper } = pane()
    await flushPromises()
    const old = Promise.withResolvers<string[]>()
    browser.previewLogs.mockReturnValueOnce(old.promise)
    preview.toggleLogs('other')
    preview.toggleLogs(server.id)
    await flushPromises()
    old.reject(new Error('stale'))
    await flushPromises()
    expect(preview.failure.value).toBe('')
    expect(preview.lines.value).toEqual(['ok'])
    browser.previewServers.mockResolvedValueOnce([])
    await vi.advanceTimersByTimeAsync(3000)
    expect(preview.logsOf.value).toBe('')
    expect(preview.lines.value).toEqual([])
    expect(browser.previewLogs).toHaveBeenCalledTimes(2)
    wrapper.unmount()
  })

  it('does not refresh a different session after stopping or report failures after unmount', async () => {
    const { session, preview, wrapper } = pane()
    await flushPromises()
    const stopping = Promise.withResolvers<undefined>()
    browser.stopPreview.mockReturnValueOnce(stopping.promise)
    const stop = preview.stop(server)
    preview.errorsOnly.value = true
    session.value = 'two'
    stopping.reject(new Error('failed'))
    await stop
    expect(preview.errorsOnly.value).toBe(false)
    expect(browser.previewServers).toHaveBeenCalledTimes(2)
    const late = Promise.withResolvers<string[]>()
    browser.previewLogs.mockReturnValueOnce(late.promise)
    preview.toggleLogs(server.id)
    wrapper.unmount()
    late.reject(new Error('stale'))
    await flushPromises()
    expect(preview.failure.value).toBe('')
  })

  it('rejects duplicate stops and keeps the failure visible independently from the logs', async () => {
    const { preview, wrapper } = pane()
    await flushPromises()
    const stopping = Promise.withResolvers<undefined>()
    browser.stopPreview.mockReturnValueOnce(stopping.promise)
    const first = preview.stop(server)
    await preview.stop(server)
    expect(browser.stopPreview).toHaveBeenCalledTimes(1)
    expect(preview.stops.get(server.id)?.pending).toBe(true)
    stopping.reject(new Error('[unavailable] offline'))
    await first
    expect(preview.stops.get(server.id)).toEqual({ error: 'offline' })
    preview.toggleLogs(server.id)
    await flushPromises()
    expect(preview.stops.get(server.id)).toEqual({ error: 'offline' })
    await preview.stop(server)
    expect(preview.stops.size).toBe(0)
    wrapper.unmount()
  })
})
