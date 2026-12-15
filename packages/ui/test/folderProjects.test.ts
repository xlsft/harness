import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { expect, it, vi } from 'vitest'
import { effectScope, markRaw } from 'vue'
import { useFolderProjects } from '~/composables/issues/useFolderProjects'
import { useSessionStore } from '~/stores/session.store'
import { MockTransport } from '~~/modules/rpc/runtime/mock'
import type { Project } from '~/lib/issues/types'

it('drops a previous server response and resolves only whole ancestor paths', async () => {
  setActivePinia(createPinia())
  const session = useSessionStore()
  session.transport = markRaw(new MockTransport())
  const delayed = Promise.withResolvers<Project[]>()
  vi.spyOn(session.transport.issues(), 'listProjects').mockReturnValueOnce(delayed.promise)
  const scope = effectScope()
  const folders = scope.run(useFolderProjects)!
  session.transport = markRaw(new MockTransport())
  await flushPromises()
  const project = folders.projects.value[0]!
  expect(project).toBeDefined()
  delayed.resolve([])
  await flushPromises()
  expect(folders.projects.value[0]).toBe(project)
  await folders.bind('/work/app', project.id)
  expect(folders.resolveProject('/work/app/src')).toBe(project)
  expect(folders.resolveProject('/work/apple')).toBeUndefined()
  session.transport = null
  expect(folders.resolveProject('/work/app')).toBeUndefined()
  scope.stop()
})
