/** Action offered by a shared row menu. */
export interface RowMenuItem {
  label: string
  run: () => unknown
  disabled?: boolean
}
