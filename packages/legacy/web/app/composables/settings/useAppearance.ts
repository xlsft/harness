// Appearance: the mode (system, light, dark) and the theme picked for each kind, kept in this browser. The
// active theme's tokens go on <html> as --color-* variables with a `light` / `dark` class; the resolved
// variables are cached for the head script (nuxt.config.ts) so the next load starts in the right theme.
import { computed, readonly, ref, watch } from 'vue'
import type { ServerBranding } from '~/gen/harness/auth/v1/directory_pb'
import { resolveServerThemes } from '~/themes/import'
import { setWindowGround } from '~~/modules/platform/desktop'
import {
  APPEARANCE_KEY, CUSTOM_THEMES_KEY, DEFAULT_MATH_FONT, THEME_CACHE_KEY, UI_SIZE_DEFAULT, isMathFont, themeById, themeVars,
  type Appearance, type AppearanceMode, type MathFont, type Theme, type ThemeKind
} from '~/themes'

const DEFAULTS: Appearance = { mode: 'system', light: '', dark: '', uiSize: UI_SIZE_DEFAULT, codeSize: 0, codeFont: '', terminalFont: '', mathFont: '' }
const size = (v: unknown, min: number, max: number, fallback: number) => typeof v === 'number' && v >= min && v <= max ? v : fallback

function read(): Appearance {
  try {
    const v = JSON.parse(localStorage.getItem(APPEARANCE_KEY) ?? '{}') as Partial<Appearance>
    return {
      mode: v.mode === 'light' || v.mode === 'dark' ? v.mode : 'system',
      light: typeof v.light === 'string' ? v.light : DEFAULTS.light,
      dark: typeof v.dark === 'string' ? v.dark : DEFAULTS.dark,
      uiSize: size(v.uiSize, 11, 18, UI_SIZE_DEFAULT),
      codeSize: size(v.codeSize, 10, 20, 0),
      codeFont: typeof v.codeFont === 'string' ? v.codeFont.slice(0, 120) : '',
      terminalFont: typeof v.terminalFont === 'string' ? v.terminalFont.slice(0, 120) : '',
      mathFont: isMathFont(v.mathFont) ? v.mathFont : ''
    }
  } catch {
    return { ...DEFAULTS }
  }
}

function readCustom(): Theme[] {
  try {
    const v = JSON.parse(localStorage.getItem(CUSTOM_THEMES_KEY) ?? '[]')
    return Array.isArray(v) ? v.filter(t => t && typeof t.id === 'string' && t.tokens && (t.kind === 'light' || t.kind === 'dark')) : []
  } catch {
    return []
  }
}

const preferences = ref<Appearance>({ ...DEFAULTS })
const custom = ref<Theme[]>([])
const server = ref<ReturnType<typeof resolveServerThemes>>(resolveServerThemes())
const themes = computed<Theme[]>(() => [...server.value.themes, ...custom.value])
const appearance = computed<Appearance>(() => {
  const selected = { ...preferences.value }
  for (const mode of ['light', 'dark'] as const) {
    if (!themes.value.some(item => item.kind === mode && item.id === selected[mode])) selected[mode] = server.value[mode].id
  }
  return selected
})
const systemDark = ref<boolean>(true)
let started = false

const kind = computed<ThemeKind>(() => appearance.value.mode === 'system' ? (systemDark.value ? 'dark' : 'light') : appearance.value.mode)
const theme = computed<Theme>(() => themeById(appearance.value[kind.value], kind.value, themes.value))
// '' in the preference means "whatever the theme says"; the default covers imported themes that leave it out.
const mathFont = computed<MathFont>(() => appearance.value.mathFont || theme.value.math || DEFAULT_MATH_FONT)

function apply(t: Theme, a: Appearance) {
  const root = document.documentElement
  const vars = themeVars(t, { mono: a.codeFont, terminal: a.terminalFont })
  // The interface size scales the whole app (main.css divides viewport heights by --app-zoom); code keeps its
  // own size, so it is divided back.
  const zoom = a.uiSize / UI_SIZE_DEFAULT
  vars['--app-zoom'] = String(zoom)
  if (a.codeSize) vars['--code-size'] = `${(a.codeSize / zoom).toFixed(3)}px`
  root.style.zoom = zoom === 1 ? '' : String(zoom)
  root.style.removeProperty('--code-size')
  if (a.codeSize) root.dataset.codeSize = ''
  else delete root.dataset.codeSize
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v)
  root.classList.toggle('dark', t.kind === 'dark')
  root.classList.toggle('light', t.kind === 'light')
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t.tokens.ground)
  // Older desktop shells may lack window tinting. The document already has the selected colors.
  void setWindowGround(t.tokens.ground).catch(() => undefined)
  try {
    localStorage.setItem(THEME_CACHE_KEY, JSON.stringify({ kind: t.kind, vars }))
  } catch { /* private mode: the next load starts from the defaults */ }
}

/** @param branding Shared palettes for the active connection, cleared on disconnect. */
export function applyServerThemes(branding?: ServerBranding) {
  server.value = resolveServerThemes(branding)
}

/** Read the stored theme once, follow system changes and apply document tokens. */
export function startAppearance() {
  if (started || !import.meta.client) return
  started = true
  preferences.value = read()
  custom.value = readCustom()
  const media = window.matchMedia('(prefers-color-scheme: dark)')
  systemDark.value = media.matches
  media.addEventListener('change', e => (systemDark.value = e.matches))
  watch([theme, appearance], ([t, a]) => apply(t, a), { immediate: true })
}

/** @returns Browser appearance, active theme and persistent theme and typography actions. */
export function useAppearance() {
  function set(patch: Partial<Appearance>) {
    preferences.value = { ...preferences.value, ...patch }
    try {
      localStorage.setItem(APPEARANCE_KEY, JSON.stringify(preferences.value))
    } catch { /* kept for this page only */ }
  }
  function saveCustom(next: Theme[]) {
    custom.value = next
    try {
      localStorage.setItem(CUSTOM_THEMES_KEY, JSON.stringify(next))
    } catch { /* kept for this page only */ }
  }
  // Adds (or replaces, by id) an imported theme and switches its kind to it.
  function importTheme(t: Theme) {
    saveCustom([...custom.value.filter(x => x.id !== t.id), t])
    set({ [t.kind]: t.id })
  }
  function removeTheme(t: Theme) {
    saveCustom(custom.value.filter(x => x.id !== t.id))
    if (appearance.value[t.kind] === t.id) set({ [t.kind]: '' })
  }
  return {
    themes,
    server,
    preferences: readonly(preferences),
    isCustom: (t: Theme) => custom.value.some(x => x.id === t.id),
    importTheme,
    removeTheme,
    appearance: readonly(appearance),
    kind,
    theme,
    mathFont,
    setMode: (mode: AppearanceMode) => set({ mode }),
    setTheme: (k: ThemeKind, id: string) => set({ [k]: id }),
    setSizes: (patch: Partial<Pick<Appearance, 'uiSize' | 'codeSize' | 'codeFont' | 'terminalFont' | 'mathFont'>>) => set(patch)
  }
}
