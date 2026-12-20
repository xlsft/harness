import ru from '../../app/i18n/locales/ru.json'
import zhHans from '../../app/i18n/locales/zh-Hans.json'

/** English UI strings mapped to translations with positional placeholders. */
export type Pack = Record<string, string>

const LOCALE_KEY = 'harness-locale'
const LOCALE_PACKS: Record<string, { name: string, messages: Pack }> = {
  'ru': { name: 'Русский', messages: ru },
  'zh-Hans': { name: '简体中文', messages: zhHans }
}

function readStoredLocale(): string {
  try {
    const stored = globalThis.localStorage?.getItem(LOCALE_KEY)
    if (stored && Object.hasOwn(LOCALE_PACKS, stored)) return stored
  } catch {
    // A webview with storage disabled can still display the English UI.
    return 'en'
  }
  return 'en'
}

// Menus and labels are constructed at module load, so the locale stays fixed until reload.
let locale = readStoredLocale()
let active = LOCALE_PACKS[locale]?.messages

/**
 * @param text English UI text used as the translation key.
 * @param values Positional substitutions for {0}, {1} and subsequent placeholders.
 * @returns Translated text or the English fallback with substitutions applied.
 */
export function tt(text: string, values?: readonly unknown[]): string {
  const translated = active && Object.hasOwn(active, text) ? active[text]! : text
  if (!values?.length) return translated
  return translated.replace(/\{(\d+)\}/g, (whole, index) => String(values[Number(index)] ?? whole))
}

/** @returns The language tag for the current document. */
export function currentLocale(): string {
  return locale
}

/** @returns Language choices with native names, starting with English. */
export function availableLocales(): { value: string, label: string }[] {
  return [{ value: 'en', label: 'English' }, ...Object.entries(LOCALE_PACKS).map(([value, pack]) => ({ value, label: pack.name }))]
}

/**
 * @param value Language tag selected on this device.
 * @returns Whether the selection was saved and the window can reload.
 */
export function chooseLocale(value: string): boolean {
  if (value !== 'en' && !Object.hasOwn(LOCALE_PACKS, value)) return false
  try {
    const storage = globalThis.localStorage
    if (!storage) return false
    if (value === 'en') storage.removeItem(LOCALE_KEY)
    else storage.setItem(LOCALE_KEY, value)
    return true
  } catch {
    return false
  }
}

/**
 * @param pack Test translations or null to restore English.
 * @param name Language tag exposed during the test.
 */
export function useTestPack(pack: Pack | null, name = 'test') {
  active = pack ?? undefined
  locale = pack ? name : 'en'
}
