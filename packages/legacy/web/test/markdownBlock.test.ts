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
  expect(wrapper.findAll('.h-caret')).toHaveLength(1)
  text.value = 'Shared (x = 12)'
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
