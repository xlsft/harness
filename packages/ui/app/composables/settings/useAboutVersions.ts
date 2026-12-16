import { computed, onMounted, onScopeDispose, ref, watch } from 'vue'
import { useAccountSession } from '~/composables/account/useAccountSession'
import { RELEASES_URL, isDevVersion, isNewer, latestReleaseTag, serverUpgradeCommands } from '~/lib/releases'
import { useConnectionStore } from '~/stores/connection.store'
import { useSessionStore } from '~/stores/session.store'

/**
 * Compare the active server with the stable release independently of the desktop updater.
 * @returns Application facts, device update controls and the current server's upgrade guidance.
 */
export function useAboutVersions() {
  const session = useSessionStore()
  const users = useUsersStore()
  const connection = useConnectionStore()
  const { desktop, host } = useAccountSession()
  const update = useAppUpdate()
  const config = useRuntimeConfig()
  const tag = ref<string>()
  const admin = ref<boolean>()
  const connected = computed<boolean>(() => users.connected)
  let disposed = false

  const facts = computed<{ label: string, value: string }[]>(() => [
    { label: tt('App'), value: `${desktop ? 'Desktop' : 'Web'} ${update.current.value || String(config.public.version)}` },
    { label: tt('Client'), value: session.clientVersion || '—' },
    { label: tt('Server'), value: [host.value || (desktop ? '' : 'this page\'s server'), session.serverVersion].filter(Boolean).join(' · ') || '—' },
    { label: tt('Models'), value: session.models.length ? `${session.models.length} available` : '—' }
  ])

  const release = computed(() => {
    const version = session.serverVersion
    if (!version || !tag.value || admin.value === undefined || isDevVersion(version) || !isNewer(tag.value, version)) return
    return {
      version, tag: tag.value, url: `${RELEASES_URL}/tag/${tag.value}`,
      commands: admin.value ? serverUpgradeCommands(tag.value) : ''
    }
  })

  onScopeDispose(() => {
    disposed = true
  })
  onMounted(async () => {
    void update.check()
    watch([() => connection.version, connected, () => session.account.role], async ([, online, role], _, cleanup) => {
      let active = true
      cleanup(() => {
        active = false
      })
      admin.value = undefined
      try {
        const allowed = online ? await users.isAdmin() : role === 'admin'
        if (active) admin.value = allowed
      } catch {
        // Older servers may only expose the role reported by the shell.
        if (active) admin.value = role === 'admin'
      }
    }, { immediate: true, flush: 'sync' })

    try {
      const latest = await latestReleaseTag()
      if (!disposed) tag.value = latest
    } catch {
      // The version facts remain useful offline, without an upgrade recommendation.
    }
  })

  return { update, facts, release, connected }
}
