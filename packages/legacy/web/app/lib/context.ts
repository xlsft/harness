import type { IconName } from '~~/modules/ui/utils/icons'

/** A command with optional keyboard hint, grouping and availability. */
export interface Item {
  label: string
  icon: IconName
  run?: () => unknown
  children?: Item[]
  kbd?: string
  divider?: boolean
  danger?: boolean
  disabled?: string
}

const commands = new WeakMap<MouseEvent, Item[]>()

/**
 * Contribute commands from the component owning a right-click before the app renders it.
 * @param event Bubbling context menu request.
 * @param items Commands bound to the clicked entity.
 */
export function addContext(event: MouseEvent, items: Item[]) {
  if (!items.length) return
  const existing = commands.get(event)
  if (existing) existing.push(...items)
  else commands.set(event, items)
}

/**
 * @param event Request reaching the menu host.
 * @returns Commands for this event only, from innermost to outermost owner.
 */
export function resolveContext(event: MouseEvent) {
  return commands.get(event)
}
