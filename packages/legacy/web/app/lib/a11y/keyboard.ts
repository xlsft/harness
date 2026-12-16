/** @returns Whether an overlay has priority over pane and session keyboard shortcuts. */
export function hasKeyboardOverlay(): boolean {
  return !!document.querySelector(
    '[aria-modal="true"], [data-reka-popper-content-wrapper], [role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"][data-state="open"]'
  )
}
