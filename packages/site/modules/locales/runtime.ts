import { useState } from '#imports'
import ru from './ru.json'

/** Shares the selected language and translates English source strings for the current page. */
export function useLanguage() {
  const language = useState<'en' | 'ru'>('language', () => 'en')
  const messages: Record<string, string> = ru
  return {
    language,
    tt: (text: string) => language.value === 'ru' ? messages[text] ?? text : text
  }
}
