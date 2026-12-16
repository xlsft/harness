import { shallowRef, watch } from 'vue'
import { useIssuesStore } from '~/stores/issues.store'
import { resolveFolderLink } from '~/lib/issues/folder'
import type { FolderProject, Project } from '~/lib/issues/types'

/**
 * Resolve device folder bindings for the active issue workspace.
 * @returns Available projects, nearest ancestor lookup and a binding action.
 */
export function useFolderProjects() {
  const issues = useIssuesStore()
  const projects = shallowRef<Project[]>([])
  const links = shallowRef<FolderProject[]>([])
  let request = 0

  async function refresh() {
    const current = ++request
    if (!issues.connection) return
    try {
      const [available, bindings] = await Promise.all([issues.listProjects(), issues.listFolderLinks()])
      if (current !== request) return
      projects.value = available
      links.value = bindings
    } catch (error) {
      if (current === request) throw error
    }
  }

  watch(() => issues.connection, () => {
    projects.value = []
    links.value = []
    void refresh().catch(() => {
      // The sidebar is also available without issue services.
    })
  }, { immediate: true, flush: 'sync' })

  watch(() => issues.projects, () => {
    if (issues.connection) void refresh().catch(() => {
      // Keep the previous sidebar when the issue service is temporarily offline.
    })
  })

  function resolveProject(cwd: string) {
    const best = resolveFolderLink(links.value, cwd)
    return projects.value.find(project => project.id === best?.projectId)
  }

  async function bind(cwd: string, projectId: string) {
    const connection = issues.connection
    if (!connection) return
    try {
      await issues.setFolderProject({ folder: cwd, projectId })
      if (connection === issues.connection) await refresh()
    } catch (error) {
      if (connection === issues.connection) throw error
    }
  }

  return { projects, links, resolveProject, bind, refresh }
}
