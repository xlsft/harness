import { onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue'
import { isDesktop } from '~~/modules/platform/desktop'

/** Measure the page's pane area and switch narrow browser windows to a single overlay pane. */
export function usePaneViewport(width: Ref<number>) {
  const workspace = ref<HTMLElement>()
  const ready = ref<boolean>()
  const paneArea = ref<HTMLElement | null>(null)
  const wide = ref<boolean>(true)
  let media: MediaQueryList | undefined

  function resize(event: MediaQueryListEvent) {
    wide.value = event.matches
  }

  // A pixel splitter mounted at zero width never initializes its layout. Keep it mounted after the first measurement.
  watch(workspace, (element, _, cleanup) => {
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      if (!entry || entry.contentRect.width <= 0 || workspace.value !== element) return
      ready.value = true
      observer.disconnect()
    })
    observer.observe(element)
    cleanup(() => observer.disconnect())
  })

  watch(paneArea, (element, _, cleanup) => {
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry && paneArea.value === element) width.value = Math.round(entry.contentRect.width)
    })
    observer.observe(element)
    cleanup(() => observer.disconnect())
  })

  onMounted(() => {
    // Desktop windows keep the side-by-side layout at every width.
    if (isDesktop()) return
    media = window.matchMedia('(min-width: 1024px)')
    wide.value = media.matches
    media.addEventListener('change', resize)
  })
  onBeforeUnmount(() => media?.removeEventListener('change', resize))

  return { workspace, ready, paneArea, wide }
}
