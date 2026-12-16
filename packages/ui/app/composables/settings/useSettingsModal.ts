import { computed } from 'vue'
import { SETTINGS_DEFAULT_SECTION } from '~/lib/settings'

/** @returns URL-backed settings actions that keep section changes in one history entry. */
export function useSettingsModal() {
  const route = useRoute()
  const router = useRouter()

  const isOpen = computed<boolean>(() => typeof route.query.settings === 'string')
  const section = computed<string>(() => String(route.query.settings || SETTINGS_DEFAULT_SECTION))

  const methods = {
    open(destination: string = SETTINGS_DEFAULT_SECTION) {
      if (isOpen.value) return methods.setSection(destination)
      router.push({ query: { ...route.query, settings: destination } })
    },
    setSection(destination: string) {
      router.replace({ query: { ...route.query, settings: destination } })
    },
    close() {
      const { settings: _, ...query } = route.query
      router.replace({ query })
    }
  }
  return { isOpen, section, ...methods }
}
