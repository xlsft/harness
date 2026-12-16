import { describe, expect, it, vi } from 'vitest'
import { followSessionLink, httpLink, systemLinkModifier } from '~/composables/session/useSessionLinks'
import { MockBrowserApi } from '~~/test/fixtures/workspace/browser'

function host(embedded = true) {
  return {
    embedded,
    platform: 'MacIntel',
    openEmbedded: vi.fn(async () => {}),
    openExternal: vi.fn(async () => {}),
    showBrowser: vi.fn()
  }
}
const click = (mods: { metaKey?: boolean, ctrlKey?: boolean } = {}) => ({ ...mods, preventDefault: vi.fn() })

describe('session link clicks', () => {
  it('opens ordinary http links in a new embedded tab without navigating the webview', async () => {
    const h = host()
    const e = click()
    expect(await followSessionLink(e, 'https://example.com/docs', h)).toBe('embedded')
    expect(e.preventDefault).toHaveBeenCalledOnce()
    expect(h.openEmbedded).toHaveBeenCalledOnce()
    expect(h.showBrowser).toHaveBeenCalledOnce()
    expect(h.openExternal).not.toHaveBeenCalled()
  })

  it('uses Cmd on macOS and Ctrl elsewhere for the system browser', async () => {
    expect(systemLinkModifier({ metaKey: true }, 'MacIntel')).toBe(true)
    expect(systemLinkModifier({ ctrlKey: true }, 'MacIntel')).toBe(false)
    expect(systemLinkModifier({ ctrlKey: true }, 'Linux x86_64')).toBe(true)
    const h = host()
    await followSessionLink(click({ metaKey: true }), 'https://example.com', h)
    expect(h.openExternal).toHaveBeenCalledOnce()
    expect(h.openEmbedded).not.toHaveBeenCalled()
  })

  it('falls back for remote/unavailable sessions and Chromium errors', async () => {
    const remote = host(false)
    expect(await followSessionLink(click(), 'https://example.com', remote)).toBe('external')
    expect(remote.openExternal).toHaveBeenCalledOnce()

    const broken = host()
    broken.openEmbedded.mockRejectedValue(new Error('no Chromium'))
    expect(await followSessionLink(click(), 'https://example.com', broken)).toBe('external')
    expect(broken.openExternal).toHaveBeenCalledOnce()
  })

  it('leaves internal links alone and blocks unsafe schemes', async () => {
    const h = host()
    for (const href of ['/issues/1', '#section', '?pane=browser', 'relative/path']) {
      const e = click()
      expect(await followSessionLink(e, href, h)).toBe('internal')
      expect(e.preventDefault).not.toHaveBeenCalled()
    }
    for (const href of ['javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd']) {
      const e = click()
      expect(await followSessionLink(e, href, h)).toBe('blocked')
      expect(e.preventDefault).toHaveBeenCalledOnce()
    }
    expect(h.openEmbedded).not.toHaveBeenCalled()
    expect(h.openExternal).not.toHaveBeenCalled()
    expect(httpLink('not a url')).toBe('')
  })

  it('opens a mock browser tab without creating a BrowserConnection', async () => {
    const api = new MockBrowserApi()
    const open = vi.spyOn(api, 'open')
    await api.openUrl('s1', 'https://example.com/docs')
    expect(open).not.toHaveBeenCalled()
    const state = await api.listTabs('s1')
    expect(state.tabs.at(-1)?.url).toBe('https://example.com/docs')
    expect(state.activeTabId).toBe(state.tabs.at(-1)?.id)
  })
})
