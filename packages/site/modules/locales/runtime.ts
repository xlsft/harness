import { useState } from '#imports'
import ru from './ru.json'
import zh from './zh-Hans.json'

const languages = [
  { code: 'en', label: 'English' },
  { code: 'ru', label: 'Русский' },
  { code: 'zh-Hans', label: '简体中文' }
] as const

type Language = typeof languages[number]['code']

const messages: Record<Language, Record<string, string>> = { en: {}, ru, 'zh-Hans': zh }

/** Shares the selected language and translates English source strings for the current page. */
export function useLanguage() {
  const language = useState<Language>('language', () => 'en')
  return {
    languages,
    language,
    tt: (text: string) => messages[language.value][text] ?? text
  }
}
