// Appearance: the mode (system, light, dark) and the theme picked for each kind, kept in this browser. The
// active theme's tokens go on <html> as --color-* variables with a `light` / `dark` class; the resolved
// variables are cached for the head script (nuxt.config.ts) so the next load starts in the right theme.
import { setWindowGround } from '~~/modules/platform/desktop'
import {
  APPEARANCE_KEY, CUSTOM_THEMES_KEY, DEFAULT_MATH_FONT, DEFAULT_THEME, THEME_CACHE_KEY, THEMES, UI_SIZE_DEFAULT, isMathFont, themeById, themeVars,
  type Appearance, type AppearanceMode, type MathFont, type Theme, type ThemeKind
} from '~/themes'

const DEFAULTS: Appearance = { mode: 'system', light: DEFAULT_THEME.light, dark: DEFAULT_THEME.dark, uiSize: UI_SIZE_DEFAULT, codeSize: 0, codeFont: '', terminalFont: '', mathFont: '' }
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

const appearance = ref<Appearance>({ ...DEFAULTS })
const custom = ref<Theme[]>([])
const systemDark = ref(true)
let started = false

const kind = computed<ThemeKind>(() => appearance.value.mode === 'system' ? (systemDark.value ? 'dark' : 'light') : appearance.value.mode)
const theme = computed<Theme>(() => themeById(appearance.value[kind.value], kind.value, custom.value))
// '' in the preference means "whatever the theme says"; the default covers imported themes that leave it out.
const mathFont = computed<MathFont>(() => appearance.value.mathFont || theme.value.math || DEFAULT_MATH_FONT)

// A font name as typed ("JetBrains Mono") quoted for font-family, unless the user wrote a list.
const family = (f: string) => /[,'"]/.test(f) ? f : `'${f}'`

function apply(t: Theme, a: Appearance) {
  const root = document.documentElement
  const vars = themeVars(t)
  // The interface size scales the whole app (main.css divides viewport heights by --app-zoom); code keeps its
  // own size, so it is divided back.
  const zoom = a.uiSize / UI_SIZE_DEFAULT
  vars['--app-zoom'] = String(zoom)
  if (a.codeFont.trim()) vars['--font-mono'] = `${family(a.codeFont.trim())}, ${vars['--font-mono']}`
  if (a.terminalFont.trim()) vars['--font-terminal'] = `${family(a.terminalFont.trim())}, ${vars['--font-terminal']}`
  if (a.codeSize) vars['--code-size'] = `${(a.codeSize / zoom).toFixed(3)}px`
  root.style.zoom = zoom === 1 ? '' : String(zoom)
  root.style.removeProperty('--code-size')
  if (a.codeSize) root.dataset.codeSize = ''
  else delete root.dataset.codeSize
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v)
  root.classList.toggle('dark', t.kind === 'dark')
  root.classList.toggle('light', t.kind === 'light')
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t.tokens.ground)
  void setWindowGround(t.tokens.ground).catch(() => {})
  try {
    localStorage.setItem(THEME_CACHE_KEY, JSON.stringify({ kind: t.kind, vars }))
  } catch { /* private mode: the next load starts from the defaults */ }
}

// Called once from the appearance plugin: reads the choice, follows the system setting and applies changes.
export function startAppearance() {
  if (started || !import.meta.client) return
  started = true
  appearance.value = read()
  custom.value = readCustom()
  const media = window.matchMedia('(prefers-color-scheme: dark)')
  systemDark.value = media.matches
  media.addEventListener('change', e => (systemDark.value = e.matches))
  watch([theme, appearance], ([t, a]) => apply(t, a), { immediate: true })
}

export function useAppearance() {
  function set(patch: Partial<Appearance>) {
    appearance.value = { ...appearance.value, ...patch }
    try {
      localStorage.setItem(APPEARANCE_KEY, JSON.stringify(appearance.value))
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
    if (appearance.value[t.kind] === t.id) set({ [t.kind]: DEFAULT_THEME[t.kind] })
  }
  return {
    themes: computed(() => [...THEMES, ...custom.value]),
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
