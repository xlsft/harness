// @vitest-environment happy-dom
import { create } from '@bufbuild/protobuf'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import DirectoryPicker from '~/components/environment/DirectoryPicker.vue'
import { ListDirectoryResponseSchema, type ListDirectoryResponse } from '~/gen/harness/agent/v1/agent_pb'
import { tt } from '~~/modules/locales/runtime'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'
import UiNotice from '~~/modules/ui/components/feedback/notice/Notice.vue'
import UiInput from '~~/modules/ui/components/form/input/Input.vue'

const listDirectory = vi.fn()
vi.mock('~/stores/environment.store', () => ({ useEnvironmentStore: () => ({ listDirectory }) }))

enableAutoUnmount(afterEach)
beforeEach(() => {
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('tt', tt)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

function mountPicker(open = true) {
  return mount(DirectoryPicker, {
    props: { open, start: '/' },
    global: {
      mocks: { tt },
      components: { UiButton, UiInput, UiNotice },
      stubs: {
        UiIcon: true, UiKeys: true,
        UiIconButton: true, UiLoader: true, UiModal: { props: ['open'], template: '<div v-if="open"><slot /></div>' }
      }
    }
  })
}

it('loads only while open and returns the resolved path of a subdirectory', async () => {
  listDirectory
    .mockResolvedValueOnce(create(ListDirectoryResponseSchema, { path: '/', entries: [{ name: 'repo' }] }))
    .mockResolvedValueOnce(create(ListDirectoryResponseSchema, { path: '/repo', parent: '/' }))
  const picker = mountPicker(false)
  expect(listDirectory).not.toHaveBeenCalled()
  await picker.setProps({ open: true })
  await flushPromises()
  await picker.get('button').trigger('click')
  await flushPromises()
  expect(listDirectory).toHaveBeenLastCalledWith('/repo')
  await picker.findAll('button').at(-1)!.trigger('click')
  expect(picker.emitted('pick')).toEqual([['/repo']])
  expect(picker.emitted('update:open')).toEqual([[false]])
})

it('keeps the new location when a previous opening finishes late', async () => {
  const delayed = Promise.withResolvers<ListDirectoryResponse>()
  listDirectory.mockReturnValueOnce(delayed.promise).mockResolvedValueOnce(create(ListDirectoryResponseSchema, { path: '/new' }))
  const picker = mountPicker()
  await picker.setProps({ open: false })
  await picker.setProps({ start: '/new', open: true })
  delayed.resolve(create(ListDirectoryResponseSchema, { path: '/old' }))
  await flushPromises()
  expect(picker.get('input').element.value).toBe('/new')
  await picker.get('button').trigger('click')
  expect(picker.emitted('pick')).toBeUndefined()
  expect(picker.emitted('update:open')).toEqual([[false]])
})

it('does not expose a raw error and preserves manual selection on older clients', async () => {
  listDirectory.mockRejectedValueOnce(new Error('[unimplemented] private details'))
  const picker = mountPicker()
  await flushPromises()
  expect(picker.get('[role="alert"]').text()).toContain('type a path')
  expect(picker.text()).not.toContain('private details')
  await picker.get('input').setValue(' /typed ')
  await picker.findAll('button').at(-1)!.trigger('click')
  expect(picker.emitted('pick')).toEqual([['/typed']])
})

it('resolves an edited path on selection instead of choosing the previous listing', async () => {
  listDirectory
    .mockResolvedValueOnce(create(ListDirectoryResponseSchema, { path: '/' }))
    .mockResolvedValueOnce(create(ListDirectoryResponseSchema, { path: '/real' }))
  const picker = mountPicker()
  await flushPromises()
  await picker.get('input').setValue('/link')
  await picker.findAll('button').at(-1)!.trigger('click')
  await flushPromises()
  expect(listDirectory).toHaveBeenLastCalledWith('/link')
  expect(picker.emitted('pick')).toEqual([['/real']])
})

it('does not silently select the old directory when listing a new one fails', async () => {
  listDirectory
    .mockResolvedValueOnce(create(ListDirectoryResponseSchema, { path: '/', entries: [{ name: 'private' }] }))
    .mockRejectedValue(new Error('access denied'))
  const picker = mountPicker()
  await flushPromises()
  await picker.get('button').trigger('click')
  await flushPromises()
  await picker.findAll('button').at(-1)!.trigger('click')
  await flushPromises()
  expect(picker.emitted('pick')).toBeUndefined()
  expect(picker.emitted('update:open')).toBeUndefined()
  expect(picker.get('input').element.value).toBe('/private')
  expect(picker.get('[role="alert"]').text()).toBe('Could not open this folder')
})

it('keeps newer edits when an earlier typed selection is still resolving', async () => {
  const delayed = Promise.withResolvers<ListDirectoryResponse>()
  listDirectory
    .mockResolvedValueOnce(create(ListDirectoryResponseSchema, { path: '/' }))
    .mockReturnValueOnce(delayed.promise)
  const picker = mountPicker()
  await flushPromises()
  await picker.get('input').setValue('/one')
  await picker.findAll('button').at(-1)!.trigger('click')
  await picker.get('input').setValue('/two')
  delayed.resolve(create(ListDirectoryResponseSchema, { path: '/one' }))
  await flushPromises()
  expect(picker.emitted('pick')).toBeUndefined()
  expect(picker.get('input').element.value).toBe('/two')
})
