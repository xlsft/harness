import type { IconName } from '~~/modules/ui/utils/icons'

/** Keyboard-selectable slash command, mention or local action. */
export interface MenuOption {
  key: string
  label: string
  detail: string
  tag?: string
  icon?: IconName
  iconCls?: string
  // Picking it does this instead of inserting anything (the "Choose folder…" row before a folder is chosen).
  run?: () => void
}

/** Action offered by a shared row menu. */
export interface RowMenuItem {
  label: string
  run: () => unknown
  disabled?: boolean
}
