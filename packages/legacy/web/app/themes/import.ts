import type { ServerBranding } from '~/gen/harness/auth/v1/directory_pb'
import { DEFAULT_FONTS, DEFAULT_THEME, RADIUS_TOKENS, THEME_TOKENS, THEMES, isMathFont, themeById, type Theme, type ThemeKind } from './index'
import { themeFromVsCode } from './vscode'

const THEME_FILE_LIMIT = 2 * 1024 * 1024

function readValues(value: unknown, keys: readonly string[], pattern: RegExp) {
  if (value === undefined) return undefined
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid theme properties')
  for (const [key, item] of Object.entries(value)) {
    if (!keys.includes(key) || typeof item !== 'string' || !pattern.test(item)) throw new Error('Invalid theme value')
  }
  return value as Record<string, string>
}

/**
 * @param source Harness theme JSON, optionally overriding only some colors.
 * @returns A validated palette with missing colors supplied by the built-in theme.
 */
export function parseTheme(source: string): Theme {
  const raw = JSON.parse(source)
  if (typeof raw?.name !== 'string' || !raw.name.trim() || raw.name.length > 100 || (raw.kind !== 'dark' && raw.kind !== 'light')) {
    throw new Error('Invalid theme metadata')
  }
  const kind: ThemeKind = raw.kind
  const tokens = readValues(raw.tokens, THEME_TOKENS, /^#(?:[a-f0-9]{3,4}|[a-f0-9]{6}|[a-f0-9]{8})$/i)
  if (!tokens || !Object.keys(tokens).length) throw new Error('Missing colors')
  return {
    id: typeof raw.id === 'string' ? raw.id : '',
    kind,
    name: raw.name.trim(),
    tokens: { ...themeById(DEFAULT_THEME[kind], kind).tokens, ...tokens },
    radius: readValues(raw.radius, RADIUS_TOKENS, /^(?:0|\d{1,3}(?:\.\d{1,3})?(?:px|rem|em|%))$/),
    fonts: readValues(raw.fonts, Object.keys(DEFAULT_FONTS), /^[\p{L}\p{N} _,'".-]{1,512}$/u),
    math: isMathFont(raw.math) ? raw.math : undefined
  }
}

/**
 * @param file Local theme file.
 * @param format Parser selected in Add theme.
 * @param scope Destination for the new palette.
 * @returns A new theme with an independent ID even when names match.
 */
export async function readTheme(file: File, format: 'json' | 'vscode', scope: 'server' | 'personal') {
  if (file.size > THEME_FILE_LIMIT) throw new Error('Theme too large')
  const source = await file.text()
  const theme = parseTheme(format === 'json' ? source : JSON.stringify(themeFromVsCode(source, file.name)))
  theme.id = `${scope}-${crypto.randomUUID()}`
  return theme
}

/**
 * @param branding Published identity or an administrator's unsaved draft.
 * @returns Valid shared themes and resolved selections for both modes.
 */
export function resolveServerThemes(branding?: ServerBranding) {
  const themes = [...THEMES]
  for (const source of branding?.customThemes ?? []) {
    try {
      const theme = parseTheme(source)
      if (/^server-[a-z0-9-]{1,80}$/.test(theme.id) && !themes.some(item => item.id === theme.id)) themes.push(theme)
    } catch {
      // A malformed or newer theme must not prevent loading the other palettes.
      continue
    }
  }
  return {
    themes,
    light: themeById(branding?.lightTheme ?? '', 'light', themes),
    dark: themeById(branding?.darkTheme ?? '', 'dark', themes)
  }
}
