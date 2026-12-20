import type { IconName } from '~~/modules/ui/utils/icons'

/** A command with optional keyboard hint, grouping and availability. */
export interface Item {
  label: string
  icon: IconName
  run: () => unknown
  kbd?: string
  divider?: boolean
  danger?: boolean
  disabled?: string
}
