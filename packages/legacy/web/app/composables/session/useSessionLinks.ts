import { resolveArtifactLinkId } from '~/lib/library/artifactAsk'
import { useBrowserStore } from '~/stores/browser.store'
import { openExternal } from '~~/modules/platform/desktop'

export type SessionLinkEvent = { metaKey?: boolean, ctrlKey?: boolean, preventDefault: () => void }
export type SessionLinkOutcome = 'internal' | 'blocked' | 'external' | 'embedded'

export function httpLink(raw = ''): string {
  try {
    const url = new URL(raw)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : ''
  } catch {
    return ''
  }
}

export function systemLinkModifier(event: Pick<SessionLinkEvent, 'metaKey' | 'ctrlKey'>, platform = navigator.platform): boolean {
  return !!event.metaKey || (!/mac/i.test(platform) && !!event.ctrlKey)
}

interface SessionLinkHost {
  embedded: boolean
  platform: string
  openEmbedded: () => Promise<unknown>
  openExternal: () => Promise<void>
  showBrowser: () => void
}

/** Shared click policy. Relative routes and hashes keep their browser behavior; unsafe schemes never navigate. */
export async function followSessionLink(event: SessionLinkEvent, raw: string | undefined, host: SessionLinkHost): Promise<SessionLinkOutcome> {
  const href = raw?.trim() ?? ''
  const url = httpLink(href)
  if (!url) {
    // No URI scheme: an application route, anchor or ordinary relative link.
    if (!/^[a-z][a-z0-9+.-]*:/i.test(href)) return 'internal'
    event.preventDefault()
    return 'blocked'
  }
  event.preventDefault()
  if (systemLinkModifier(event, host.platform) || !host.embedded) {
    await host.openExternal()
    return 'external'
  }
  try {
    await host.openEmbedded()
    host.showBrowser()
    return 'embedded'
  } catch {
    await host.openExternal()
    return 'external'
  }
}

export function useSessionLinks() {
  const store = useSessionStore()
  const browser = useBrowserStore()
  const { openPane } = usePanes()
  const { openArtifact, embedded } = useArtifactOpen()

  return (event: MouseEvent, href?: string) => {
    const id = href && resolveArtifactLinkId(href, store.account.server)
    if (id) {
      event.preventDefault()
      return openArtifact(id, systemLinkModifier(event) ? 'external' : 'auto')
    }
    const session = store.current
    return followSessionLink(event, href, {
      embedded: embedded.value,
      platform: navigator.platform,
      openEmbedded: () => browser.openBrowser({ sessionId: session!.meta.id, url: httpLink(href) }),
      openExternal: () => openExternal(httpLink(href)),
      showBrowser: () => openPane('browser')
    })
  }
}
