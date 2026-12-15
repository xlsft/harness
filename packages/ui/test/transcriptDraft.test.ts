// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { computed } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Draft from '~/components/transcript/diff/Draft.vue'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'
import { tt } from '~~/modules/locales/runtime'

afterEach(() => vi.unstubAllGlobals())

function editor(editing: boolean) {
  vi.stubGlobal('computed', computed)
  return mount(Draft, {
    props: { editing, modelValue: '' },
    global: { mocks: { tt }, components: { UiButton }, stubs: { UiKeys: true } }
  })
}

describe('diff comment editor', () => {
  it('keeps keyboard shortcuts and emits text', async () => {
    const wrapper = editor(false)
    expect(wrapper.get('button:last-child').attributes('disabled')).toBeDefined()
    const field = wrapper.get('textarea[data-draft]')
    await field.setValue('review')
    expect(wrapper.emitted('update:modelValue')).toEqual([['review']])
    await field.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('save')).toBeUndefined()
    await field.trigger('keydown', { key: 'Enter', ctrlKey: true })
    await field.trigger('keydown', { key: 'Enter', metaKey: true })
    expect(wrapper.emitted('save')).toHaveLength(2)
    await field.trigger('keydown', { key: 'Escape' })
    expect(wrapper.emitted('cancel')).toHaveLength(1)
    wrapper.unmount()
  })

  it('allows clearing an existing comment', async () => {
    const wrapper = editor(true)
    await wrapper.get('button:last-child').trigger('click')
    expect(wrapper.emitted('save')).toHaveLength(1)
    wrapper.unmount()
  })
})
