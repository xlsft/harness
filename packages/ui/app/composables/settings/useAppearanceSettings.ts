import { computed } from 'vue'
import { useAppearance } from './useAppearance'
import { CODE_SIZE_DEFAULT, DEFAULT_MATH_FONT, MATH_FONTS, MATH_FONT_LABELS, UI_SIZE_DEFAULT, isMathFont, resolveThemeFont, themeById } from '~/themes'
import { themeFromVsCode } from '~/themes/vscode'
import { availableLocales, chooseLocale, currentLocale, tt } from '~~/modules/locales/runtime'

function sizeOptions(sizes: number[], defaultSize?: number) {
  return sizes.map(n => ({ value: String(n), label: `${n} px`, hint: n === defaultSize ? 'default' : undefined }))
}

/** @returns Appearance controls, light and dark previews and browser-local import and language actions. */
export function useAppearanceSettings() {
  const settings = useAppearance()
  const { appearance, theme, themes, setSizes } = settings
  const toast = useToast()
  const uiSizes = sizeOptions([12, 13, 14, 15, 16], UI_SIZE_DEFAULT)
  const codeSizes = [
    { value: '0', label: tt('Default · {0} px', [CODE_SIZE_DEFAULT]) },
    ...sizeOptions([11, 12, 13, 14, 15, 16])
  ]

  const mathOptions = computed(() => [
    { value: '', label: tt('Theme default · {0}', [MATH_FONT_LABELS[theme.value.math ?? DEFAULT_MATH_FONT]]) },
    ...MATH_FONTS.map(font => ({ value: font, label: MATH_FONT_LABELS[font] }))
  ])
  const fontFields = computed(() => [
    {
      key: 'codeFont', label: tt('Code font'), placeholder: 'e.g. JetBrains Mono',
      description: tt('A monospace font installed on this computer; empty: the theme\'s.')
    },
    {
      key: 'terminalFont', label: tt('Terminal font'),
      placeholder: resolveThemeFont(theme.value, 'terminal').split(',')[0]!.replace(/['"]/g, '').trim(),
      description: tt('Any installed font; empty: the theme\'s Nerd Font, with icons for prompts and tools.')
    }
  ] as const)
  const previews = computed(() => (['light', 'dark'] as const).map((kind) => {
    const selected = themeById(appearance.value[kind], kind, themes.value)
    return { theme: selected, font: resolveThemeFont(selected, 'mono', appearance.value.codeFont) }
  }))

  function sizeField(key: 'uiSize' | 'codeSize') {
    return computed({
      get: () => String(appearance.value[key]),
      set: (value: string) => setSizes({ [key]: Number(value) })
    })
  }
  const mode = computed({
    get: () => appearance.value.mode,
    set(value: string) {
      if (value === 'light' || value === 'dark' || value === 'system') settings.setMode(value)
    }
  })
  const mathFont = computed({
    get: () => appearance.value.mathFont,
    set: (value: string) => setSizes({ mathFont: isMathFont(value) ? value : '' })
  })

  function saveFont(key: 'codeFont' | 'terminalFont', event: Event) {
    const value = (event.target as HTMLInputElement).value
    if (value !== appearance.value[key]) setSizes({ [key]: value })
  }

  function pickLocale(value: string) {
    chooseLocale(value)
    window.location.reload()
  }

  async function importFile(file: File) {
    try {
      const imported = themeFromVsCode(await file.text(), file.name)
      settings.importTheme(imported)
      toast.add({ title: tt('Imported {0}', [imported.name]), description: tt('Now your {0} theme.', [imported.kind]), color: 'neutral' })
    } catch (cause) {
      toast.add({ title: tt('Could not import the theme'), description: cause instanceof Error ? cause.message : String(cause), color: 'error' })
    }
  }

  return {
    appearance, themes, kind: settings.kind, isCustom: settings.isCustom, removeTheme: settings.removeTheme, setTheme: settings.setTheme,
    mode, uiSize: sizeField('uiSize'), codeSize: sizeField('codeSize'), uiSizes, codeSizes, mathFont, mathOptions,
    fontFields, saveFont, previews, importFile, locales: availableLocales(), locale: currentLocale(), pickLocale
  }
}
