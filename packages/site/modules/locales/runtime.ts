import { useState } from '#imports'
import { languages, resolveLanguage } from './language'

const LANGUAGE_KEY = 'harness.site.language'

type Language = typeof languages[number]['code']

/** Shares the selected language and translates English source strings for the current page. */
export function useLanguage() {
  const language = useState<Language>('language', () => 'en')
  const requested = useState<Language>('requested-language', () => 'en')
  const messages = useState<Record<string, string>>('messages', () => ({}))

  async function activate(code: Language) {
    requested.value = code
    if (language.value === code) return
    try {
      const catalog = code === 'en' ? {} : code === 'ru'
        ? (await import('./ru.json')).default
        : (await import('./zh-Hans.json')).default
      if (requested.value !== code) return
      messages.value = catalog
      language.value = code
    } catch (error) {
      if (requested.value !== code) return
      requested.value = language.value
      console.error('Failed to load site translations', error)
    }
  }

  function initialize() {
    const preferred = navigator.languages.length ? navigator.languages : [navigator.language]
    let saved: string | null
    try {
      saved = localStorage.getItem(LANGUAGE_KEY)
    } catch {
      // When site storage is blocked, browser preferences still work.
      saved = null
    }
    return activate(resolveLanguage(saved, preferred))
  }

  async function select(code: Language) {
    await activate(code)
    if (requested.value !== code) return
    try {
      localStorage.setItem(LANGUAGE_KEY, code)
    } catch {
      // The selection remains active for this visit when storage is blocked.
      return
    }
  }

  return {
    initialize,
    select,
    requested,
    languages,
    language,
    tt: (text: string) => messages.value[text] ?? text
  }
}
