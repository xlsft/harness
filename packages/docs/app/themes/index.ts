import dark from './dark.json'
import light from './light.json'

/** Browser key shared by the first paint and later theme changes. */
export const THEME_KEY = 'harness-docs-theme'

/** Color tokens keyed by the site's theme names. */
export const THEME_TOKENS = { dark: dark.tokens, light: light.tokens } as const

/** Theme selected by the reader or the system. */
export type Theme = keyof typeof THEME_TOKENS
