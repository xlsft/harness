import { tt } from '~~/modules/locales/runtime'

/** Ordered patch layouts. The first layout is also the default for persisted preferences. */
export const DIFF_MODES = ['unified', 'split'] as const

/** Layout shared between transcript patches and the session review pane. */
export type DiffMode = typeof DIFF_MODES[number]

/** @returns Localized choices for both the inline tabs and the review menu. */
export function resolveDiffTabs() {
  const labels = { unified: tt('Unified'), split: tt('Split') }
  return DIFF_MODES.map(value => ({ value, label: labels[value] }))
}
