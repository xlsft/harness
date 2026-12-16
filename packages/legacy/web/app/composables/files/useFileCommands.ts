import { isDesktop, openWithDefaultApp, revealInFolder } from '~~/modules/platform/desktop'

/**
 * Share composer mentions and native file commands across workspace menus.
 * @returns The available host actions and a queue for paths formatted by the calling workspace.
 */
export function useFileCommands() {
  const paths = useState<string[]>('composer-attach', () => [])
  return {
    desktop: isDesktop(),
    openWithDefaultApp,
    revealInFolder,
    attach(path: string) {
      paths.value = [...paths.value, path]
    }
  }
}

/**
 * Request a whole file from outside the Files pane.
 * @returns An action that publishes the path before opening the pane.
 */
export function useOpenFile() {
  const { openPane } = usePanes()
  const path = useState<string>('files-open-path', () => '')
  return (target: string) => {
    path.value = target
    openPane('files')
  }
}
