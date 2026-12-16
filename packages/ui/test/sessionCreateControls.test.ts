// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, onMounted, ref } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import ProjectImport from '~/components/session/create/ProjectImport.vue'
import Worktree from '~/components/session/create/Worktree.vue'
import { MockProjectImportApi } from '~~/test/fixtures/import/project'
import type { ProjectImportReport } from '~/lib/import/project'
import { tt } from '~~/modules/locales/runtime'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'
import UiIconButton from '~~/modules/ui/components/element/icon-button/IconButton.vue'

enableAutoUnmount(afterEach)
beforeEach(() => {
  for (const [key, value] of Object.entries({ computed, onMounted, ref, tt })) vi.stubGlobal(key, value)
})
afterEach(() => vi.unstubAllGlobals())

it('keeps the worktree card and footer in sync from either switch', async () => {
  const wrapper = mount({
    components: { Worktree },
    data: () => ({ worktree: false }),
    template: '<Worktree v-model="worktree" detail="Branch" /><Worktree v-model="worktree" />'
  }, { global: { mocks: { tt }, stubs: { UiIcon: true } } })
  const buttons = wrapper.findAll('[role="switch"]')
  expect(buttons[0]!.text()).toContain('Work in a worktree')
  expect(buttons[1]!.text()).toBe('Worktree')
  await buttons[1]!.trigger('click')
  expect(buttons.map(item => item.attributes('aria-checked'))).toEqual(['true', 'true'])
  expect(buttons[0]!.text()).toContain('Worktree')
  await buttons[0]!.trigger('click')
  expect(buttons.map(item => item.attributes('aria-checked'))).toEqual(['false', 'false'])
})

async function mountOffer() {
  const api = new MockProjectImportApi(() => true)
  const scanProject = vi.spyOn(api, 'scan')
  const runProject = vi.spyOn(api, 'run')
  const dismiss = vi.spyOn(api, 'dismissProjectImport')
  vi.stubGlobal('useImportsStore', () => ({
    scanProject: api.scan.bind(api), runProject: api.run.bind(api), dismissProjectImport: api.dismissProjectImport.bind(api)
  }))
  const wrapper = mount({
    components: { ProjectImport },
    data: () => ({ cwd: '/first' }),
    template: '<ProjectImport :key="cwd" :cwd="cwd" />'
  }, {
    global: {
      mocks: { tt }, components: { UiButton, UiIconButton },
      stubs: { UiIcon: true, UTooltip: { template: '<slot />' } }
    }
  })
  await flushPromises()
  const accept = () => wrapper.findAll('button').find(button => button.text() === 'Import')!.trigger('click')
  return { wrapper, scanProject, runProject, dismiss, accept }
}

it('keeps the import opt-in and leaves another folder untouched by an older report', async () => {
  const { wrapper, scanProject, runProject, dismiss, accept } = await mountOffer()
  const old = Promise.withResolvers<ProjectImportReport>()
  runProject.mockReturnValueOnce(old.promise)
  await wrapper.get('[aria-expanded]').trigger('click')
  expect(wrapper.text()).toContain('once you trust this folder')
  expect(runProject).not.toHaveBeenCalled()
  await accept()
  await accept()
  expect(runProject).toHaveBeenCalledExactlyOnceWith('/first')
  expect(wrapper.get('[aria-label="Dismiss"]').attributes('disabled')).toBeDefined()
  await wrapper.setData({ cwd: '/second' })
  await flushPromises()
  old.resolve(await new MockProjectImportApi(() => true).run('/first'))
  await flushPromises()
  expect(scanProject.mock.calls).toEqual([['/first'], ['/second']])
  expect(wrapper.get('[aria-expanded]').attributes('aria-expanded')).toBe('false')
  await wrapper.get('[aria-label="Dismiss"]').trigger('click')
  expect(dismiss).toHaveBeenCalledExactlyOnceWith({ path: '/second', dismissed: true })
  expect(wrapper.text()).toBe('')
})

it('keeps a failed offer available for retry and shows the final report without another scan', async () => {
  const { wrapper, runProject, scanProject, accept } = await mountOffer()
  runProject.mockRejectedValueOnce(new Error('Unavailable'))
  await accept()
  await flushPromises()
  expect(wrapper.find('[role=alert]').exists()).toBe(true)
  await accept()
  await flushPromises()
  expect(wrapper.text()).toBe('Imported 5 into .harness and AGENTS.md.')
  expect(scanProject).toHaveBeenCalledOnce()
})
