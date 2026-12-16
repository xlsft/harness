import { THEME_KEY, THEME_TOKENS, type Theme } from '../themes'

/**
 * Share appearance across this Nuxt app, isolated per server request.
 * @returns The active theme and actions for explicit theme changes.
 */
export function useAppearance() {
  const kind = useState<Theme>('appearance', () => 'dark')
  const methods = {
    apply(theme: Theme) {
      kind.value = theme
      const root = document.documentElement
      for (const [token, value] of Object.entries(THEME_TOKENS[theme])) {
        root.style.setProperty(`--color-${token}`, value)
      }
      root.classList.remove('light', 'dark')
      root.classList.add(theme)
      root.dataset.theme = theme
      try {
        localStorage.setItem(THEME_KEY, theme)
      } catch {
        // The current page can still use this choice when storage is blocked.
        return
      }
    },
    toggle() {
      methods.apply(kind.value === 'dark' ? 'light' : 'dark')
    }
  }

  onMounted(() => {
    const theme = document.documentElement.dataset.theme
    if (theme === 'light' || theme === 'dark') {
      methods.apply(theme)
      return
    }
    methods.apply(matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
  })

  return { kind: readonly(kind), ...methods }
}
