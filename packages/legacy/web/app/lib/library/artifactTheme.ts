import { resolveThemeFont, type Theme } from '~/themes'

/**
 * @param href Server-generated launch or viewer URL.
 * @param theme Current interface theme, without account or device preferences.
 * @returns An embedded-only fragment. It stays out of HTTP requests and shared links.
 */
export function resolveArtifactThemeUrl(href: string, theme: Theme) {
  const url = new URL(href)
  const params = new URLSearchParams({ scheme: theme.kind, font: resolveThemeFont(theme, 'sans') })
  for (const token of ['ground', 'surface', 'hover', 'raised', 'line', 'line-strong', 'text', 'strong', 'muted', 'accent', 'bad'] as const) {
    params.set(token, theme.tokens[token])
  }
  for (const key of ['control', 'box', 'panel'] as const) params.set(key, theme.radius?.[key] ?? '0px')
  url.hash = 'harness-theme=' + params.toString()
  return url.href
}
