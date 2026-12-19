// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { computed, effectScope } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Run from '~/components/settings/import/Run.vue'
import { useImportRun } from '~/composables/forms/useImportRun'
import { IDLE_RUN, type ImportHandlers, type ImportReport } from '~/lib/import/types'
import { tt } from '~~/modules/locales/runtime'

afterEach(() => vi.unstubAllGlobals())

it('serializes runs, preserves cancelled progress and cancels a retry on disposal', async () => {
  const task = Promise.withResolvers<ImportReport | null>()
  const cancel = vi.fn(() => task.resolve(null))
  const execute = vi.fn(({ onProgress }: ImportHandlers) => {
    onProgress?.({ done: 1, total: 4, current: 'settings' })
    return { cancel, done: task.promise }
  })
  const settled = vi.fn()
  const scope = effectScope()
  const form = scope.run(() => useImportRun(() => true, execute, settled))!
  const first = form.start()
  await form.start()
  expect(execute).toHaveBeenCalledOnce()
  expect(form.run.value).toMatchObject({ phase: 'running', current: 'settings' })
  form.cancel()
  await first
  expect(form.run.value).toMatchObject({ phase: 'cancelled', done: 1, total: 4 })
  expect(settled).toHaveBeenCalledOnce()
  form.reset()
  const retry = Promise.withResolvers<ImportReport | null>()
  execute.mockReturnValueOnce({ done: retry.promise, cancel: () => retry.resolve(null) })
  const second = form.start()
  scope.stop()
  await second
  expect(settled).toHaveBeenCalledTimes(2)
})

it('renders both report variants and forwards cancel and retry once', async () => {
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('tt', tt)
  const wrapper = mount(Run, {
    props: { run: { ...IDLE_RUN, phase: 'running', done: 1, total: 4 } },
    global: { mocks: { tt }, stubs: { UiButton: { template: '<button><slot /></button>' } } }
  })
  expect(wrapper.get('[role=progressbar]').attributes('aria-valuenow')).toBe('25')
  await wrapper.get('button').trigger('click')
  expect(wrapper.emitted('cancel')).toEqual([[]])
  const item = { name: 'a', section: 'skills', kind: 'skill', note: '' }
  await wrapper.setProps({ run: { ...IDLE_RUN, phase: 'done', items: [
    { ...item, status: 'queued' },
    { ...item, status: 'error', note: 'Unavailable' }
  ] } })
  expect(wrapper.text()).toContain('1 waiting to upload')
  expect(wrapper.get('ul').text()).toContain('Unavailable')
  expect(wrapper.findAll('li')).toHaveLength(1)
  await wrapper.setProps({ statuses: {
    new: 'new', exists: 'exists', skipped: 'skipped', manual: 'manual', imported: 'imported', queued: 'waiting', error: 'failed'
  } })
  expect(wrapper.findAll('li')).toHaveLength(2)
  expect(wrapper.get('ul').text()).toContain('failed · Unavailable')
  await wrapper.get('button').trigger('click')
  expect(wrapper.emitted('again')).toEqual([[]])
  wrapper.unmount()
})

it('requests cancellation only once while the stream is still closing', async () => {
  const task = Promise.withResolvers<ImportReport | null>()
  const cancel = vi.fn()
  const scope = effectScope()
  const form = scope.run(() => useImportRun(() => true, () => ({ cancel, done: task.promise })))!
  const pending = form.start()
  form.cancel()
  form.cancel()
  scope.stop()
  task.resolve(null)
  await pending
  expect(cancel).toHaveBeenCalledOnce()
})

it('ignores a retired progress callback during the next import', async () => {
  const scope = effectScope()
  const task = Promise.withResolvers<ImportReport | null>()
  const execute = vi.fn((_handlers: ImportHandlers) => ({ cancel: vi.fn(), done: task.promise }))
    .mockReturnValueOnce({ cancel: vi.fn(), done: Promise.resolve(null) })
  const form = scope.run(() => useImportRun(() => true, execute))!
  await form.start()
  form.reset()
  const pending = form.start()
  execute.mock.calls[1]![0].onProgress?.({ done: 1, total: 2, current: 'new' })
  execute.mock.calls[0]![0].onProgress?.({ done: 8, total: 9, current: 'old' })
  task.resolve(null)
  await pending
  expect(form.run.value).toMatchObject({ phase: 'cancelled', done: 1, total: 2, current: '' })
  scope.stop()
})

it('shows one scan state at a time and exposes choices only while idle', async () => {
  vi.stubGlobal('computed', computed)
  const wrapper = mount(Run, {
    props: { run: IDLE_RUN, scanning: 'Scanning' },
    slots: { default: 'Choose items' },
    global: { mocks: { tt }, stubs: { UiButton: true } }
  })
  expect(wrapper.text()).toBe('Scanning')
  await wrapper.setProps({ scanning: undefined, error: 'Unavailable' })
  expect(wrapper.get('[role=alert]').text()).toBe('Unavailable')
  await wrapper.setProps({ error: undefined, empty: 'Nothing found' })
  expect(wrapper.text()).toBe('Nothing found')
  await wrapper.setProps({ empty: undefined })
  expect(wrapper.text()).toBe('Choose items')
  await wrapper.setProps({ run: { ...IDLE_RUN, phase: 'running' } })
  expect(wrapper.text()).not.toContain('Choose items')
  wrapper.unmount()
})

it('detaches a previous machine without cancelling its import or publishing its result', async () => {
  const task = Promise.withResolvers<ImportReport | null>()
  const cancel = vi.fn()
  const settled = vi.fn()
  const scope = effectScope()
  const form = scope.run(() => useImportRun(() => true, () => ({ cancel, done: task.promise }), settled))!
  const pending = form.start()
  form.detach()
  scope.stop()
  task.resolve(null)
  await pending
  expect(cancel).not.toHaveBeenCalled()
  expect(settled).not.toHaveBeenCalled()
})
