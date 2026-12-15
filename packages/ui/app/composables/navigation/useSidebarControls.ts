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
  const inset = computed<string>(() => {
    if (overlay) return 'pl-4'
    return collapsed.value ? 'pl-[92px]' : 'pl-4 max-lg:pl-[92px]'
  })
  return { collapsed, sidebarOpen, overlay, inset }
}
