import { shallowRef, watch } from 'vue'
import { DIFF_MODES } from '~/lib/files/diff.mode'

const VIEW_CHOICES = {
  history: { key: 'harness.historyGrouping.v1', options: ['directory', 'project', 'none'] },
  diff: { key: 'harness-diff-view', options: DIFF_MODES }
} as const

/**
 * Restore a local view preference, falling back to its first option.
 * @param name View that owns the preference.
 * @returns A writable selection restricted to the view's options.
 */
export function useViewChoice<Name extends keyof typeof VIEW_CHOICES>(name: Name) {
  const { key, options } = VIEW_CHOICES[name]
  type Choice = typeof VIEW_CHOICES[Name]['options'][number]
  const choice = shallowRef<Choice>(options[0])
  try {
    const saved = localStorage.getItem(key)
    choice.value = options.find(option => option === saved) ?? options[0]
  } catch {
    // Keep the default when browser storage is disabled.
  }
  watch(choice, (value) => {
    try {
      localStorage.setItem(key, value)
    } catch {
      // View changes remain available for the lifetime of the component.
      return
    }
  })
  return choice
}
