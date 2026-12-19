import { resolveArtifactChannel } from './artifactAsk'
import type { Theme } from '~/themes'
import { resolvePageTheme } from '~/themes/page'

/**
 * @param href Server-generated launch or viewer URL.
 * @param theme Current interface theme, without account or device preferences.
 * @param sessionId Session whose composer can accept a reviewed artifact draft.
 * @returns A launch fragment. Only the embedded viewer receives a draft channel. It stays out of HTTP requests and shared links.
 */
export function resolveArtifactThemeUrl(href: string, theme: Theme, sessionId?: string) {
  const url = new URL(href)
  const params = resolvePageTheme(theme)
  if (sessionId && crypto.subtle) params.set('ask', resolveArtifactChannel(url, sessionId))
  url.hash = 'harness-theme=' + params.toString()
  return url.href
}
