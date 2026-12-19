// @vitest-environment happy-dom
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
  expect(wrapper.findAll('.h-stream')).toHaveLength(1)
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

it('maps anchors on the renderer only after chat streaming ends', async () => {
  const MDC = defineComponent({ props: ['value'], template: '<slot :body="{}" :data="{}" />' })
  const MDCRenderer = defineComponent({ props: ['components'], template: '<div />' })
  const mathFont = ref<string>('computer-modern')
  for (const [name, value] of Object.entries({ useId, computed, prepareMath, rehypeMath, useAppearance: () => ({ mathFont }) })) vi.stubGlobal(name, value)
  const wrapper = mount(MarkdownBlock, {
    props: { text: 'https://example.org', chat: true, streaming: true },
    global: { components: { MDC, MDCRenderer } }
  })
  const renderer = wrapper.getComponent(MDCRenderer)
  expect(renderer.props('components')).toBeUndefined()
  const cancel = vi.fn()
  vi.stubGlobal('requestAnimationFrame', () => 7)
  vi.stubGlobal('cancelAnimationFrame', cancel)
  await wrapper.setProps({ text: 'Final answer' })
  await wrapper.setProps({ streaming: false })
  expect(cancel).toHaveBeenCalledWith(7)
  expect(wrapper.getComponent(MDC).props('value')).toBe('Final answer')
  expect(wrapper.classes()).not.toContain('h-stream')
  expect(renderer.props('components')).toEqual({ a: 'prose-chat-link' })
  await wrapper.setProps({ chat: false })
  expect(renderer.props('components')).toBeUndefined()
  wrapper.unmount()
})
