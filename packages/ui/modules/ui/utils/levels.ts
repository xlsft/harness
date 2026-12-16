import type { UiLevel } from '../types'

/**
 * @param levels Ordered choices offered by the control.
 * @param selected The current identifier, retained as a fallback while choices load.
 * @param recommended Optional preferred identifier.
 * @returns The visible label and whether the selected choice is recommended.
 */
export function resolveLevelLabel(levels: UiLevel[], selected: string, recommended?: string) {
  const level = levels.find(item => item.id === selected)
  return { label: level?.label ?? selected, recommended: !!level && level.id === recommended }
}
