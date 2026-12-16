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

/** Shared tab presentation. The parent owns the value and any associated domain data. */
export interface UiTab<Value extends string | number | undefined = string | number | undefined> {
  value: Value
  label: string
  title?: string
  count?: number
  preview?: boolean
  status?: {
    text: string | number
    title?: string
    tone?: 'danger' | 'warning'
  }
}

/** An ordered choice with a stable identifier and a visible label. */
export interface UiLevel {
  id: string
  label: string
}
