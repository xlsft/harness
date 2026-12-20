import type { TranscriptView } from '~/stores/styles.store'
import { computed, nextTick, ref, watch } from 'vue'
import { chaptersOf, type Chapter } from '~/lib/session/links'
import { buildTranscript, type Block } from '~/lib/session/transcript'
import type { SessionState } from '~/lib/session/types'

const HISTORY_PAGE_SIZE = 120
const HISTORY_PREFETCH_PX = 800
const LATEST_EDGE_PX = 120

/**
 * Keep paging and navigation local to one mounted, bottom-anchored transcript.
 * @param session The session displayed in this frame.
 * @param pendingCount Number of messages in the client queue and local outbox.
 * @param view Current session detail level.
 * @param items Projected transcript with the selected answer versions.
 * @returns Visible history, chapter navigation, pinned plan and scroll controls.
 */
export function useTranscriptViewport(session: () => SessionState, pendingCount: () => number, view: () => TranscriptView = () => 'normal', items = () => session().items) {
  const scroller = ref<HTMLElement | null>(null)
  const content = ref<HTMLElement | null>(null)
  const scrolledUp = ref<boolean>(false)
  const limit = ref<number>(HISTORY_PAGE_SIZE)
  const sessionId = computed<string>(() => session().meta.id)
  const transcript = computed(() => buildTranscript(items(), view()))
  const blocks = computed<Block[]>(() => {
    const all = transcript.value.blocks
    return all.length > limit.value ? all.slice(-limit.value) : all
  })
  const pinnedPlan = computed(() => transcript.value.pinnedPlan)
  const chapters = computed<Chapter[]>(() => chaptersOf(items()))
  const latest = computed(() => items().findLast(item => item.kind === 'user' || item.kind === 'assistant'))

  function onScroll() {
    const element = scroller.value
    if (!element) return
    // With column-reverse, scrollTop is zero at the newest edge and negative in history.
    scrolledUp.value = element.scrollTop < -LATEST_EDGE_PX
    const remaining = element.scrollHeight - element.clientHeight + element.scrollTop
    if (remaining < HISTORY_PREFETCH_PX && limit.value < transcript.value.blocks.length) limit.value += HISTORY_PAGE_SIZE
  }

  function toBottom(behavior: ScrollBehavior = 'smooth') {
    scroller.value?.scrollTo({ top: 0, behavior })
  }

  async function jump(id: string) {
    const owner = sessionId.value
    limit.value = Infinity
    await nextTick()
    if (sessionId.value !== owner) return
    scroller.value?.querySelector(`[data-chapter="${CSS.escape(id)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  // WebViews without scroll anchoring keep the bottom fixed even while reading
  // history. Compensate for streamed growth there, except when prepending a page.
  watch([content, sessionId], ([column], _, cleanup) => {
    const viewport = scroller.value
    if (!column || !viewport || CSS.supports('overflow-anchor', 'auto')) return
    let height = column.offsetHeight
    let first = column.firstElementChild
    const observer = new ResizeObserver(() => {
      const next = column.offsetHeight
      if (viewport.scrollTop < 0 && first === column.firstElementChild) {
        viewport.scrollTop -= next - height
      }
      height = next
      first = column.firstElementChild
    })
    observer.observe(column)
    cleanup(() => observer.disconnect())
  }, { flush: 'post' })

  watch(sessionId, () => {
    limit.value = HISTORY_PAGE_SIZE
    scrolledUp.value = false
  })
  // Observe identity rather than streamed text. Session and message IDs can contain delimiters.
  watch([sessionId, () => latest.value?.kind, () => latest.value?.id, pendingCount],
    ([id, kind, , count], [previousId, , , previousCount]) => {
      if (id !== previousId) toBottom('auto')
      else if (kind === 'user' || count > previousCount || scroller.value?.scrollTop === 0) toBottom()
    }, { flush: 'post' })

  return { scroller, content, scrolledUp, blocks, pinnedPlan, chapters, jump, onScroll, toBottom }
}
