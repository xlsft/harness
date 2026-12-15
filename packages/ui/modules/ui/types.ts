/** Only the host decides which workspace commands the current panel supports. */
export interface PanelControls {
  close: () => void
  expand?: () => void
}

/** A string value with a visible label and optional hint or category. */
export interface UiSelectOption {
  value: string
  label: string
  hint?: string
  group?: string
  /** Additional search terms that stay out of the visible label. */
  keywords?: string
}
