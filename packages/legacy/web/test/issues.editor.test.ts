// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { computed, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import IssuesEditor from '~/components/issues/Editor.vue'
import { tt } from '~~/modules/locales/runtime'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'
import UiNotice from '~~/modules/ui/components/feedback/notice/Notice.vue'

afterEach(() => vi.unstubAllGlobals())

function mountEditor(props: InstanceType<typeof IssuesEditor>['$props']) {
  for (const [name, value] of Object.entries({ ref, computed, watch, tt })) vi.stubGlobal(name, value)
  return mount(IssuesEditor, { props, global: { components: { UiButton, UiNotice }, mocks: { tt } } })
}

it('shares one lock between submission and confirmed deletion, including retries', async () => {
  const request = Promise.withResolvers<undefined>()
  const remove = vi.fn(() => request.promise)
  const save = vi.fn(async () => {})
  const wrapper = mountEditor({ save, remove })
  try {
    const deleteButton = wrapper.findAll('button').at(-1)!
    await deleteButton.trigger('click')
    expect(remove).not.toHaveBeenCalled()
    expect(deleteButton.text()).toBe(tt('Delete with all its issues'))
    await deleteButton.trigger('click')
    await wrapper.trigger('submit')
    expect(remove).toHaveBeenCalledExactlyOnceWith()
    expect(save).not.toHaveBeenCalled()
    expect(wrapper.get('button[type=submit]').attributes('disabled')).toBeDefined()
    request.reject(new Error('[internal] Cannot remove'))
    await flushPromises()
    expect(wrapper.get('[role=alert]').text()).toBe('Cannot remove')
    await wrapper.trigger('submit')
    expect(save).toHaveBeenCalledExactlyOnceWith()
  } finally {
    wrapper.unmount()
  }
})

it('offers creation and close without a delete action for a new project', async () => {
  const wrapper = mountEditor({ save: async () => {}, submitLabel: tt('Create') })
  try {
    expect(wrapper.findAll('button').map(button => button.text())).toEqual([tt('Create'), tt('Close')])
    await wrapper.get('button[type=button]').trigger('click')
    expect(wrapper.emitted('close')).toHaveLength(1)
  } finally {
    wrapper.unmount()
  }
})

it('keeps project dialog actions outside the scrollable fields and cancels without saving', async () => {
  const save = vi.fn(async () => {})
  const wrapper = mountEditor({ save, dialog: true, submitLabel: tt('Create project') })
  try {
    const footer = wrapper.get('.dialog-actions')
    expect(wrapper.get('.dialog-body').find('[type=submit]').exists()).toBe(false)
    expect(footer.findAll('button').map(button => button.text())).toEqual([tt('Cancel'), tt('Create project')])
    await footer.get('button[type=button]').trigger('click')
    expect(wrapper.emitted('close')).toHaveLength(1)
    expect(save).not.toHaveBeenCalled()
  } finally {
    wrapper.unmount()
  }
})
