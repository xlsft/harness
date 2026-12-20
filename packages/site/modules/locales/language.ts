/** Languages offered by the site, with names in their own scripts. */
export const languages = [
  { code: 'en', label: 'English' },
  { code: 'ru', label: 'Русский' },
  { code: 'zh-Hans', label: '简体中文' }
] as const

/** Match a manual selection first, then browser languages in preference order.
 * @param saved Previously selected site language.
 * @param preferred Browser language tags.
 * @returns The matching site language, falling back to English.
 */
export function resolveLanguage(saved: string | null, preferred: readonly string[]) {
  const selected = languages.find(({ code }) => code === saved)
  if (selected) return selected.code
  for (const tag of preferred) {
    const base = tag.toLowerCase().split('-')[0]
    const match = languages.find(({ code }) => code.split('-')[0] === base)
    if (match) return match.code
  }
  return 'en'
}
