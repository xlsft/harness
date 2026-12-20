// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { computed, defineComponent, nextTick, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { useStream } from '~/composables/transcript/useStream'
import Thinking from '~/components/transcript/message/Thinking.vue'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function createStream() {
  const groups = new Map<string, Set<StaticRange>>()
  const time = vi.spyOn(performance, 'now').mockReturnValue(0)
  let paint: FrameRequestCallback | undefined
  vi.stubGlobal('CSS', { highlights: groups })
  vi.stubGlobal('Highlight', Set)
  vi.stubGlobal('StaticRange', Object)
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    paint = callback
    return 1
  })
  return {
    groups,
    advance(ms: number) {
      time.mockReturnValue(ms)
      paint?.(ms)
    }
  }
}

it('fades only appended prose after a long pause, even across inline Markdown nodes', async () => {
  const stream = createStream()
  const page = mount(defineComponent({
    props: ['text'],
    setup() {
      useStream(() => true)
    },
    template: '<div ref="stream"><p>First <strong>{{ text }}</strong></p></div>'
  }), { props: { text: 'word' } })
  await nextTick()
  stream.advance(900)
  expect(stream.groups.size).toBe(0)
  await page.setProps({ text: 'word two' })
  await vi.waitFor(() => expect(stream.groups.get('h-stream-0')?.size).toBe(1))
  const [range] = stream.groups.get('h-stream-0')!
  expect(range!.startContainer).toBe(page.get('strong').element.firstChild)
  expect(range!.startOffset).toBe(4)
  expect(range!.endOffset).toBe(8)
  stream.advance(1040)
  expect(stream.groups.get('h-stream-7')?.size).toBe(1)
  stream.advance(1300)
  expect(stream.groups.size).toBe(0)
  page.unmount()
})

it('keeps overlapping thinking fragments independent and clears highlights on unmount', async () => {
  const stream = createStream()
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('ref', ref)
  const page = mount(Thinking, {
    props: { streaming: true, text: 'One' },
    global: { stubs: { UiIcon: true } }
  })
  await nextTick()
  stream.advance(140)
  await page.setProps({ text: 'One\ntwo' })
  await vi.waitFor(() => expect(stream.groups.size).toBe(2))
  expect(page.get('.whitespace-pre-wrap').element.textContent).toBe('One\ntwo')
  stream.advance(300)
  expect(stream.groups.size).toBe(1)
  page.unmount()
  expect(stream.groups.size).toBe(0)
})
