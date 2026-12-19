// @vitest-environment happy-dom
import { parseMarkdown } from '@nuxtjs/mdc/runtime'
import { mount } from '@vue/test-utils'
import { computed, defineComponent, nextTick, ref, useId } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import MarkdownBlock from '~/components/markdown/Block.vue'
import { prepareMath, rehypeMath } from '~/utils/markdown'

afterEach(() => vi.unstubAllGlobals())

it('isolates equal initial text, keeps streaming updates in one cache and remounts on a font change', async () => {
  const mathFont = ref('computer-modern')
  const text = ref('Shared')
  const MDC = defineComponent({ props: ['value', 'cacheKey', 'parserOptions'], template: '<div>{{ value }}</div>' })
  for (const [name, value] of Object.entries({ useId, computed, prepareMath, rehypeMath, useAppearance: () => ({ mathFont }) })) vi.stubGlobal(name, value)
  const wrapper = mount({
    components: { MarkdownBlock },
    setup: () => ({ text }),
    template: '<MarkdownBlock :text="text" streaming /><MarkdownBlock text="Shared" />'
  }, { global: { components: { MDC } } })
  const blocks = wrapper.findAllComponents(MDC)
  const initial = blocks[0]!.props('cacheKey')
  expect(blocks[1]!.props('cacheKey')).not.toBe(initial)
  expect(wrapper.find('.h-caret').exists()).toBe(false)
  const schedule = vi.fn()
  vi.stubGlobal('requestAnimationFrame', schedule.mockReturnValue(1))
  text.value = 'Shared (x'
  await nextTick()
  text.value = 'Shared (x = 12)'
  await nextTick()
  expect(schedule).toHaveBeenCalledOnce()
  expect(blocks[0]!.text()).toBe('Shared')
  schedule.mock.calls[0]![0]()
  await nextTick()
  expect(blocks[0]!.props('cacheKey')).toBe(initial)
  expect(blocks[0]!.text()).toBe('Shared (x = 12)')
  expect(blocks[1]!.text()).toBe('Shared')
  mathFont.value = 'katex-sans'
  await nextTick()
  const updated = wrapper.getComponent(MDC)
  expect(updated.element).not.toBe(blocks[0]!.element)
  expect(updated.props('cacheKey')).not.toBe(initial)
  expect(updated.props('parserOptions').rehype.plugins['rehype-math'].options.font).toBe('katex-sans')
  wrapper.unmount()
})

it('renders chat chips during streaming and after the final frame', async () => {
  const text = '[Read](https://example.org/docs) and https://example.org'
  const { body } = await parseMarkdown(text)
  const MDC = defineComponent({ props: ['value'], setup: () => ({ body }), template: '<slot :body="body" :data="{}" />' })
  const MDCRenderer = defineComponent({ props: ['components', 'body'], template: '<div />' })
  const mathFont = ref<string>('computer-modern')
  for (const [name, value] of Object.entries({ useId, computed, prepareMath, rehypeMath, useAppearance: () => ({ mathFont }) })) vi.stubGlobal(name, value)
  const wrapper = mount(MarkdownBlock, {
    props: { text, chat: true, streaming: true },
    global: { components: { MDC, MDCRenderer } }
  })
  const renderer = wrapper.getComponent(MDCRenderer)
  expect(renderer.props('components')).toEqual({ a: 'prose-chat-link' })
  const anchors = renderer.props('body').children[0].children
  expect(anchors[0].props.href).toBe('https://example.org/docs')
  expect(anchors[0].props.incomplete).toBeUndefined()
  expect(anchors.at(-1).props.incomplete).toBe(true)
  const cancel = vi.fn()
  vi.stubGlobal('requestAnimationFrame', () => 7)
  vi.stubGlobal('cancelAnimationFrame', cancel)
  await wrapper.setProps({ text: 'Final answer' })
  await wrapper.setProps({ streaming: false })
  expect(cancel).toHaveBeenCalledWith(7)
  expect(wrapper.getComponent(MDC).props('value')).toBe('Final answer')
  expect(renderer.props('components')).toEqual({ a: 'prose-chat-link' })
  expect(renderer.props('body').children[0].children.at(-1).props.incomplete).toBeUndefined()
  await wrapper.setProps({ chat: false })
  expect(renderer.props('components')).toBeUndefined()
  wrapper.unmount()
})
