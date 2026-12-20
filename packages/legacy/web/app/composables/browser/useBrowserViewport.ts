import { computed, onBeforeUnmount, onMounted, ref, type Ref } from 'vue'
import type { BrowserConnection, BrowserDock } from '~/lib/browser/connection'
import type { BrowserActionVM, BrowserFrame, ViewportPreset } from '~/lib/browser/state'
import type { OpenBrowserOptions } from '~/lib/browser/types'

const VIEWPORT_MIN_WIDTH = 320
const VIEWPORT_MIN_HEIGHT = 240
const VIEWPORT_MAX_SCALE = 3
const VIEWPORT_RESIZE_DELAY = 90

/**
 * Size the browser stream and project coordinates between page and panel CSS pixels.
 * @param connection Current browser receiving viewport changes.
 * @param frame Dimensions of the last painted frame, independent of the requested size.
 * @param dock Native splitter geometry when inspecting the page.
 * @returns Mount points, coordinate transforms and viewport commands for the surface.
 */
export function useBrowserViewport(
  connection: () => BrowserConnection | null,
  frame: Readonly<Ref<Pick<BrowserFrame, 'width' | 'height'> | null>>,
  dock?: Readonly<Ref<BrowserDock | undefined>>
) {
  const canvas = ref<HTMLCanvasElement | null>(null)
  const stage = ref<HTMLElement | null>(null)
  const stageSize = ref<{ width: number, height: number }>({ width: 0, height: 0 })
  const preset = ref<ViewportPreset>('custom')
  let resizeTimer: ReturnType<typeof setTimeout> | undefined
  let refittedTab: string | undefined
  let observer: ResizeObserver | undefined
  let display: MediaQueryList | undefined

  const drawn = computed<{ width: number, height: number }>(() => {
    const image = dock?.value ? { width: dock.value.outerWidth, height: dock.value.outerHeight } : frame.value
    const { width, height } = stageSize.value
    if (!image?.width || !image.height || !width || !height) return { width: 0, height: 0 }
    // Follow the splitter immediately while Chrome renders the final layout.
    if (preset.value === 'custom' && !connection()?.browser?.realChrome && width >= VIEWPORT_MIN_WIDTH && height >= VIEWPORT_MIN_HEIGHT) {
      return { width, height }
    }
    const scale = Math.min(1, width / image.width, height / image.height)
    return { width: image.width * scale, height: image.height * scale }
  })

  function point(event: MouseEvent) {
    const image = frame.value
    const rect = canvas.value?.getBoundingClientRect()
    if (!image?.width || !image.height || !rect?.width || !rect.height) return null
    return {
      x: ((event.clientX - rect.left) / rect.width) * image.width,
      y: ((event.clientY - rect.top) / rect.height) * image.height
    }
  }

  function resolveTarget(rect: BrowserActionVM['rect']) {
    const image = frame.value
    if (!rect || !image?.width || !image.height) return null
    return {
      left: `${(rect.x / image.width) * 100}%`,
      top: `${(rect.y / image.height) * 100}%`,
      width: `${(rect.width / image.width) * 100}%`,
      height: `${(rect.height / image.height) * 100}%`
    }
  }

  function resolveFit() {
    return {
      width: Math.max(VIEWPORT_MIN_WIDTH, Math.round(stageSize.value.width)),
      height: Math.max(VIEWPORT_MIN_HEIGHT, Math.round(stageSize.value.height)),
      deviceScaleFactor: Math.min(VIEWPORT_MAX_SCALE, Math.max(1, window.devicePixelRatio || 1))
    }
  }

  function viewportOption(): OpenBrowserOptions {
    if (preset.value !== 'custom') return { viewport: { preset: preset.value } }
    const size = resolveFit()
    return stageSize.value.width && stageSize.value.height ? { viewport: { preset: 'custom', ...size } } : {}
  }

  function cancelResize() {
    clearTimeout(resizeTimer)
    resizeTimer = undefined
    refittedTab = undefined
  }

  function fit() {
    cancelResize()
    if (preset.value !== 'custom' || connection()?.browser?.realChrome || !stageSize.value.width || !stageSize.value.height) return
    const { width, height, deviceScaleFactor } = resolveFit()
    connection()?.setViewport('custom', width, height, deviceScaleFactor)
  }

  // A newly attached tab can keep its launch dimensions without another panel resize.
  // Retry once per mismatch so a slow or fixed-size stream cannot cause a resize loop.
  function checkFrame(image: BrowserFrame) {
    if (preset.value !== 'custom' || resizeTimer !== undefined || !stageSize.value.width || !stageSize.value.height) return
    const { width, height } = resolveFit()
    if (image.width === width && image.height === height) {
      refittedTab = undefined
      return
    }
    const browser = connection()?.browser
    if (browser?.realChrome || (browser?.activeTabId && browser.activeTabId !== image.tabId) || refittedTab === image.tabId) return
    fit()
    refittedTab = image.tabId
  }

  function pickViewport(next: ViewportPreset) {
    preset.value = next
    if (next === 'custom') return fit()
    cancelResize()
    connection()?.setViewport(next)
  }

  function watchDisplay() {
    display?.removeEventListener('change', onDisplayChange)
    display = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
    display.addEventListener('change', onDisplayChange)
  }

  function onDisplayChange() {
    watchDisplay()
    fit()
  }

  onMounted(() => {
    if (!stage.value) return
    watchDisplay()
    observer = new ResizeObserver(([entry]) => {
      if (!entry) return
      const { width, height } = entry.contentRect
      if (stageSize.value.width === width && stageSize.value.height === height) return
      stageSize.value = { width, height }
      if (preset.value !== 'custom') return
      cancelResize()
      resizeTimer = setTimeout(fit, VIEWPORT_RESIZE_DELAY)
    })
    if (stage.value) observer.observe(stage.value)
  })
  onBeforeUnmount(() => {
    display?.removeEventListener('change', onDisplayChange)
    observer?.disconnect()
    cancelResize()
  })

  return { point, checkFrame, cancelResize, viewportOption, view: { canvas, stage, drawn, preset, pickViewport, resolveTarget } }
}
