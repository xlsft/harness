// @vitest-environment happy-dom
import { mount, type VueWrapper } from '@vue/test-utils'
import { computed } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { taskMessage } from '~/lib/session/delivery'
import TranscriptToolOutput from '~/components/transcript/tool/Output.vue'
import TranscriptMessageUser from '~/components/transcript/message/User.vue'
import UiAnnotationCard from '~~/modules/ui/components/data/annotation-card/AnnotationCard.vue'
import AnnotationPreview from '~/components/transcript/message/AnnotationPreview.vue'
import ArtifactsContext from '~/components/artifacts/Context.vue'
import { tt } from '~~/modules/locales/runtime'

const image = { kind: 'image' as const, name: 'shot.png', mediaType: 'image/png', size: 1, url: 'data:image/png;base64,AA==' }
const document = { kind: 'document' as const, name: 'notes.pdf', mediaType: 'application/pdf', size: 10 }
let wrapper: VueWrapper | undefined
let openImage: ReturnType<typeof vi.fn>

beforeEach(() => {
  openImage = vi.fn()
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('tt', tt)
  vi.stubGlobal('useImageViewer', () => ({ open: openImage }))
  vi.stubGlobal('parseReview', () => null)
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  vi.unstubAllGlobals()
})

function show(props: { text?: string, commands?: ReadonlySet<string>, attachments?: (typeof image | typeof document)[], queued?: boolean, pending?: boolean }) {
  wrapper = mount(TranscriptMessageUser, {
    props: { text: '', ...props },
    global: {
      components: { ArtifactsContext, TranscriptToolOutput, UiAnnotationCard },
      stubs: {
        TranscriptMessageMedia: { props: ['files'], template: '<div data-media>{{ files.length }}</div>' },
        UPopover: {
          data: () => ({ open: false }),
          template: '<span @mouseenter.capture="open = true"><slot /><slot v-if="open" name="content" /></span>'
        },
        TranscriptMessageReview: true,
        UiIcon: true
      },
      mocks: { tt }
    }
  })
  return wrapper
}

it.each([{}, { queued: true }, { pending: true }])('renders absolute paths literally for %o', (state) => {
  const text = '/Users/xlsft/Projects check this'
  const box = show({ text, ...state })
  expect(box.text()).toContain(text)
  expect(box.find('.border-accent').exists()).toBe(false)
})

it.each(['/tmp', '/Users', '/unlisted text'])('requires an exact catalog match for %s', (text) => {
  const box = show({ text, commands: new Set(['/help', '/user']) })
  expect(box.find('.border-accent').exists()).toBe(false)
  expect(box.text()).toContain(text)
})

it('highlights the complete command with a path argument', () => {
  const box = show({ text: '/fe:test /Users/xlsft/Projects', commands: new Set(['/fe:test']) })
  expect(box.get('.border-accent').text()).toBe('/fe:test')
})

it('renders shared task output through the tool renderer as literal text', () => {
  const box = show({ text: taskMessage.create('b123', 'hello\n<script>') })
  expect(box.get('pre').text()).toBe('hello\n<script>')
  expect(box.text()).toContain('b123')
})

describe('queued and pending attachments', () => {
  it('shows only a muted thumbnail for a queued image-only message', () => {
    const box = show({ attachments: [image], queued: true })
    const img = box.get('img[alt="shot.png"]')
    expect(img.element.parentElement!.tagName).toBe('SPAN')
    expect(img.element.parentElement!.className).toContain('opacity-60')
    expect(box.text()).not.toContain('Files only')
    expect(box.find('.border-dashed').exists()).toBe(false)
  })

  it('keeps only the compact preview for queued documents', () => {
    const box = show({ attachments: [document], queued: true })
    expect(box.get('[data-media]').text()).toBe('1')
    expect(box.text()).not.toContain('Files only')
    expect(box.find('.border-dashed').exists()).toBe(false)
  })

  it('keeps the text bubble beside a queued image with text', () => {
    const box = show({ text: 'look at this', attachments: [image], queued: true })
    expect(box.text()).toContain('look at this')
    expect(box.find('.border-dashed').exists()).toBe(true)
    expect(box.get('img').element.parentElement!.tagName).toBe('SPAN')
  })

  it('mutes a pending image without making it clickable, while sent images still open', async () => {
    let box = show({ attachments: [image], pending: true })
    expect(box.get('img').element.parentElement!.tagName).toBe('SPAN')
    expect(box.get('img').element.parentElement!.className).toContain('opacity-60')
    box.unmount()

    box = show({ attachments: [image] })
    const button = box.get('button[aria-label="Open shot.png"]')
    await button.trigger('click')
    expect(openImage).toHaveBeenCalledWith(image.url)
  })
})

it.each([{}, { queued: true }, { pending: true }])('renders artifact references as cards for %o', (state) => {
  const box = show({ text: '> Artifact art_123 · v3 · Sales\n> Total\n\nExplain', ...state })
  const card = box.getComponent(ArtifactsContext)
  expect(card.text()).toContain('Sales')
  expect(card.text()).toContain('v3')
  expect(card.text()).toContain('Total')
  expect(box.text()).not.toContain('art_123')
  expect(box.text()).toContain('Explain')
})

it.each([{}, { pending: true }, { queued: true }])('presents annotated replies as read-only cards alongside the message for %o', async (state) => {
  const quote = 'Full selected passage '.repeat(20).trim()
  const box = show({ ...state, text: `> Annotation 1\n> ${quote}\nComment: first\n  second\n\n> Annotation 2\n> more\n\nBody` })
  const cards = box.findAllComponents(UiAnnotationCard)
  expect(cards).toHaveLength(2)
  expect(cards[0]!.text()).toContain('first\nsecond')
  expect(cards[1]!.text()).toContain('Annotation 2')
  expect(box.text()).toContain('Body')
  expect(box.text()).not.toContain('Comment:')
  expect(box.find('input, textarea').exists()).toBe(false)
  expect(box.find('button button').exists()).toBe(false)
  await cards[0]!.trigger('mouseenter')
  const preview = box.getComponent(AnnotationPreview)
  expect(preview.text()).toContain(quote)
  expect(preview.text()).toContain('first\nsecond')
  expect(preview.find('button, input, textarea').exists()).toBe(false)
  if (!('queued' in state)) {
    await cards[0]!.trigger('click')
    expect(box.emitted('edit')).toBeUndefined()
  }
})
