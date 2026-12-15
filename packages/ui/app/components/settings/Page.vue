<script setup lang="ts">
import type { UiSelectOption } from '~~/modules/ui/types'
import { createSettings } from '~/lib/settings'
import type { ManagedPolicyView } from '~~/modules/rpc/runtime/types'

const props = defineProps<{
  // The web console without a client: only what talks to the server itself.
  serverOnly?: boolean
}>()

const connection = useConnectionStore()
const preferences = usePreferencesStore()
const modal = useSettingsModal()
const access = useAccess()

const catalog = createSettings()
type Section = ReturnType<typeof catalog.allowed>[number]

const query = ref<string>('')
const managed = ref<ManagedPolicyView>()

const allowed = computed<Section[]>(() => catalog.allowed({
  serverOnly: props.serverOnly,
  managed: managed.value?.active,
  can: access.can
}))
const sections = computed<readonly Section[]>(() => catalog.search(allowed.value, query.value))
const options = computed<UiSelectOption[]>(() => allowed.value.map(({ key, label, keywords }) => ({
  value: key, label, keywords
})))
const section = computed<Section['key']>(() =>
  allowed.value.find(item => item.key === modal.section.value)?.key ?? (props.serverOnly ? 'account' : 'appearance')
)

watch(() => connection.version, async (version) => {
  managed.value = undefined
  if (!version) return
  await access.load()
  if (version !== connection.version || props.serverOnly) return
  try {
    const preferencesForServer = await preferences.read()
    if (version === connection.version) managed.value = preferencesForServer.managedPolicy
  } catch {
    // The client still enforces its policy when the settings summary is unavailable.
  }
}, { immediate: true })
</script>

<template>
  <div class="flex min-h-0 flex-1 max-md:flex-col">
    <nav
      :aria-label="tt('Settings sections')"
      class="shrink-0 border-b border-line p-3 md:hidden"
    >
      <UiSelect
        :model-value="section"
        :options="options"
        :aria-label="tt('Settings sections')"
        @update:model-value="modal.setSection"
      />
    </nav>
    <nav
      :aria-label="tt('Settings sections')"
      class="flex w-[200px] shrink-0 flex-col gap-[2px] overflow-y-auto border-r border-line p-3 max-md:hidden"
    >
      <UiInput
        v-model="query"
        icon="search"
        size="md"
        type="search"
        :placeholder="tt('Search')"
        :aria-label="tt('Search settings')"
        class="mb-2 shrink-0"
      />
      <template
        v-for="(s, i) in sections"
        :key="s.key"
      >
        <div
          v-if="i > 0 && sections[i - 1]!.group !== s.group"
          class="-mx-3 my-1.5 h-px shrink-0 bg-line"
        />
        <button
          type="button"
          class="nav-row px-[9px] hover:bg-hover"
          :class="section === s.key ? 'nav-row-current' : ''"
          :aria-current="section === s.key ? 'page' : undefined"
          @click="modal.setSection(s.key)"
        >
          <UiIcon :name="s.icon" />{{ s.label }}
        </button>
      </template>
      <p
        v-if="!sections.length"
        class="m-0 px-[9px] py-2 text-[12px] text-muted"
      >
        {{ tt('Nothing matches.') }}
      </p>
    </nav>

    <div class="min-w-0 flex-1 overflow-y-auto px-(--set-gutter) pt-5 pb-8 [--set-gutter:28px] max-sm:[--set-gutter:16px]">
      <SettingsAppearanceFrame v-if="section === 'appearance'" />

      <SettingsAccountUsage
        v-else-if="section === 'usage'"
        :key="connection.version"
      />

      <SettingsSessionsSandbox v-else-if="section === 'sandbox'" />

      <SettingsSessionsHooks v-else-if="section === 'hooks'" />

      <SettingsConnectionsCodeHosts v-else-if="section === 'codehosts'" />
      <SettingsHostsFrame v-else-if="section === 'hosts'" />

      <SettingsConnectionsCatalog
        v-else-if="section === 'trackers' || section === 'knowledge'"
        :key="section"
        :variant="section === 'trackers' ? 'tracker' : 'knowledge'"
      />
      <SettingsHostsRemote v-else-if="section === 'remote'" />

      <SettingsChatFrame v-else-if="section === 'chat'" />

      <SettingsSessionsFrame
        v-else-if="section === 'sessions'"
        :managed="managed"
      />

      <SettingsSessionsMemory v-else-if="section === 'memory'" />

      <SettingsImportFrame v-else-if="section === 'import'" />

      <template v-else-if="section === 'models' || section === 'classifiers'">
        <p
          v-if="section === 'models' && (managed?.restrictProviders || managed?.personalProvidersDisabled)"
          role="status"
          class="m-0 mb-4 border border-default px-3 py-2 text-[12px] text-toned"
        >
          {{ tt('Set by your administrator:') }}
          <template v-if="managed?.restrictProviders">
            {{ tt('only {0} may be used.', [managed.allowedProviders.join(', ') || 'no providers']) }}
          </template>
          <template v-if="managed?.personalProvidersDisabled">
            {{ tt('Personal providers are not allowed.') }}
          </template>
        </p>
        <SettingsModelsProviders
          :key="section"
          :group="section === 'models' ? 'llm' : 'classifier'"
        />
        <template v-if="section === 'models' && !serverOnly">
          <SettingsModelsLocal />
          <SettingsModelsAcp />
        </template>
      </template>

      <SettingsSearchFrame v-else-if="section === 'search'" />
      <SettingsSpeechFrame v-else-if="section === 'speech'" />
      <SettingsModelsImages
        v-else-if="section === 'images'"
        :server-only="serverOnly"
      />
      <SettingsComputerFrame v-else-if="section === 'computer'" />
      <SettingsHostsSsh v-else-if="section === 'ssh'" />

      <SettingsUsersFrame
        v-else-if="section === 'users'"
        :key="connection.version"
      />

      <SettingsUsersRoles v-else-if="section === 'roles'" />

      <SettingsIdentityLdap v-else-if="section === 'ldap'" />

      <SettingsIdentitySso v-else-if="section === 'sso'" />

      <SettingsIdentityProvisioning v-else-if="section === 'provisioning'" />

      <SettingsAuditFrame v-else-if="section === 'audit'" />

      <SettingsPolicyFrame
        v-else-if="section === 'policy'"
        :key="connection.version"
        :managed="managed"
      />

      <SettingsAccountProfile v-else-if="section === 'account'" />

      <SettingsAboutFrame v-else />
    </div>
  </div>
</template>
