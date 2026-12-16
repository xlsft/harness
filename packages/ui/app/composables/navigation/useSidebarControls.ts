import { computed } from 'vue'
import { isDesktop } from '~~/modules/platform/desktop'

/**
 * Coordinate the page header with the sidebar column and its narrow-screen overlay.
 * @returns Sidebar visibility, overlay availability and space for native window controls.
 */
export function useSidebarControls() {
  const collapsed = useState<boolean>('sidebar-collapsed', () => false)
  const sidebarOpen = useState<boolean>('sidebar-open', () => false)
  const overlay = !isDesktop()
  const fullInset = overlay ? 'pl-2' : 'pl-[92px]'
  const inset = computed<string>(() => {
    if (overlay) return 'pl-4'
    return collapsed.value ? fullInset : 'pl-4 max-lg:pl-[92px]'
  })
  return { collapsed, sidebarOpen, overlay, inset, fullInset }
}
