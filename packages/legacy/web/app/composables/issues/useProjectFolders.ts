import { ref } from 'vue'
import { useIssuesStore } from '~/stores/issues.store'
import { tt } from '~~/modules/locales/runtime'

/**
 * @param initial Device folders linked when the editor opened.
 * @returns A private folder draft and incremental updates that never delete files.
 */
export function useProjectFolders(initial: string[] = []) {
  const issues = useIssuesStore()
  const connection = issues.connection
  const folders = ref([...initial])
  const saved = new Set(initial)

  function checkConnection() {
    if (connection !== issues.connection) throw new Error(tt('The connection changed. Reopen the project.'))
  }

  async function prepare(id?: string) {
    checkConnection()
    const paths = new Set(folders.value)
    const add = [...paths].filter(path => !saved.has(path))
    const remove = [...saved].filter(path => !paths.has(path))
    if (add.length || remove.length) {
      const links = await issues.listFolderLinks()
      checkConnection()
      for (const path of add) {
        const link = links.find(item => item.folder === path)
        if (link && link.projectId !== id) throw new Error(tt('Unlink {0} from its current project first.', [path]))
      }
      for (const path of remove) {
        if (links.find(item => item.folder === path)?.projectId !== id) throw new Error(tt('Folder links changed. Reopen the project.'))
      }
    }

    return async (projectId: string) => {
      for (const folder of [...add, ...remove]) {
        checkConnection()
        const include = paths.has(folder)
        await issues.setFolderProject({ folder, projectId: include ? projectId : '' })
        if (include) saved.add(folder)
        else saved.delete(folder)
      }
      checkConnection()
    }
  }

  return { folders, prepare, checkConnection }
}
