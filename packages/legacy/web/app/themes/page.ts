import { resolveThemeFont, type Theme } from '~/themes'

/**
 * @param theme Active interface theme.
 * @returns Presentation values for standalone Harness pages without account or session data.
 */
export function resolvePageTheme(theme: Theme) {
  const params = new URLSearchParams({ scheme: theme.kind, font: resolveThemeFont(theme, 'sans') })
  for (const token of ['ground', 'surface', 'hover', 'raised', 'line', 'line-strong', 'text', 'strong', 'muted', 'accent', 'on-accent', 'ok', 'bad'] as const) {
    params.set(token, theme.tokens[token])
  }
  for (const key of ['control', 'box', 'panel'] as const) params.set(key, theme.radius?.[key] ?? '0px')
  return params
}
