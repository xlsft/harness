import { useState } from '#imports'
import { languages, resolveLanguage } from './language'
import ru from './ru.json'
import zh from './zh-Hans.json'

const LANGUAGE_KEY = 'harness.site.language'

type Language = typeof languages[number]['code']

const messages: Record<Language, Record<string, string>> = { en: {}, ru, 'zh-Hans': zh }

/** Shares the selected language and translates English source strings for the current page. */
export function useLanguage() {
  const language = useState<Language>('language', () => 'en')

  function initialize() {
    const preferred = navigator.languages.length ? navigator.languages : [navigator.language]
    let saved: string | null
    try {
      saved = localStorage.getItem(LANGUAGE_KEY)
    } catch {
      // When site storage is blocked, browser preferences still work.
      saved = null
    }
    language.value = resolveLanguage(saved, preferred)
  }

  function select(code: Language) {
    language.value = code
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
    languages,
    language,
    tt: (text: string) => messages[language.value][text] ?? text
  }
}
