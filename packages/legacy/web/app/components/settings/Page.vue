<script setup lang="ts">
import { useSettingsNavigation } from '~/composables/settings/useSettingsNavigation'

const props = defineProps<{ serverOnly?: boolean }>()

const { query, groups, options, section, select, managed, version } = useSettingsNavigation(() => props.serverOnly)
</script>

<template>
  <div
    data-settings-controls
    class="flex min-h-0 flex-1 max-md:flex-col"
  >
    <nav
      :aria-label="tt('Settings sections')"
      class="shrink-0 border-b border-line p-3 md:hidden"
    >
      <UiSelect
        :model-value="section"
        :options="options"
        :aria-label="tt('Settings sections')"
        @update:model-value="select"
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
        v-for="(group, index) in groups"
        :key="group.name"
      >
        <div
          v-if="index > 0"
          class="-mx-3 my-1.5 h-px shrink-0 bg-line"
        />
        <button
          v-for="item in group.items"
          :key="item.key"
          type="button"
          class="nav-row px-[9px] hover:bg-hover"
          :class="section === item.key ? 'nav-row-current' : ''"
          :aria-current="section === item.key ? 'page' : undefined"
          @click="select(item.key)"
        >
          <UiIcon :name="item.icon" />{{ item.label }}
        </button>
      </template>
      <p
        v-if="!groups.length"
        class="m-0 px-[9px] py-2 text-[12px] text-muted"
      >
        {{ tt('Nothing matches.') }}
      </p>
    </nav>

    <div
      :key="section"
      class="relative min-w-0 flex-1 overflow-y-auto px-(--set-gutter) pt-5 pb-8 [--set-gutter:28px] max-sm:[--set-gutter:16px]"
    >
      <SettingsAppearanceFrame
        v-if="section === 'appearance'"
        :key="version"
      />

      <SettingsAccountUsage
        v-else-if="section === 'usage'"
        :key="version"
      />

      <SettingsStyles
        v-else-if="section === 'styles'"
        :key="version"
      />

      <SettingsSessionsSandbox v-else-if="section === 'sandbox'" />

      <SettingsSessionsHooks v-else-if="section === 'hooks'" />

      <SettingsConnectionsCodeHosts
        v-else-if="section === 'codehosts'"
        :server-only="serverOnly"
      />
      <SettingsAppsFrame
        v-else-if="section === 'chat-apps'"
        :key="version"
      />
      <SettingsCloudFrame
        v-else-if="section === 'cloud'"
        :key="version"
      />

      <SettingsConnectionsCatalog
        v-else-if="section === 'trackers' || section === 'knowledge'"
        :key="section"
        :server-only="serverOnly"
        :variant="section === 'trackers' ? 'tracker' : 'knowledge'"
      />

      <SettingsSessionsFrame
        v-else-if="section === 'sessions'"
        :server-only="serverOnly"
        :managed="managed"
      />

      <SettingsSessionsMemory
        v-else-if="section === 'memory'"
        :server-only="serverOnly"
      />

      <SettingsImportFrame v-else-if="section === 'import'" />

      <template v-else-if="section === 'models' || section === 'classifiers'">
        <p
          v-if="section === 'models' && (managed?.restrictProviders || managed?.personalProvidersDisabled)"
          role="status"
          class="m-0 mb-4 border border-default px-3 py-2 text-[12px] text-toned"
        >
          {{ tt('Set by your administrator:') }}
          <template v-if="managed?.restrictProviders">
            {{ managed.allowedProviders.length ? tt('only {0} may be used.', [managed.allowedProviders.join(', ')]) : tt('No providers are allowed.') }}
          </template>
          <template v-if="managed?.personalProvidersDisabled">
            {{ tt('Personal providers are not allowed.') }}
          </template>
        </p>
        <SettingsModelsProviders
          :key="section"
          :server-only="serverOnly"
          :group="section === 'models' ? 'llm' : 'classifier'"
        />
      </template>

      <SettingsSearchFrame v-else-if="section === 'search'" />
      <SettingsSpeechFrame
        v-else-if="section === 'speech' || section === 'tts'"
        :key="section"
        :server-only="serverOnly"
        :kind="section === 'speech' ? 'stt' : 'tts'"
      />
      <SettingsModelsImages
        v-else-if="section === 'images'"
        :server-only="serverOnly"
      />
      <SettingsComputerFrame v-else-if="section === 'computer'" />
      <SettingsHostsSsh v-else-if="section === 'ssh'" />

      <SettingsUsersFrame
        v-else-if="section === 'users'"
        :key="version"
      />

      <SettingsUsersRoles v-else-if="section === 'roles'" />

      <SettingsIdentityLdap v-else-if="section === 'ldap'" />

      <SettingsIdentitySso v-else-if="section === 'sso'" />

      <SettingsIdentityProvisioning v-else-if="section === 'provisioning'" />

      <SettingsAuditFrame v-else-if="section === 'audit'" />

      <SettingsPolicyFrame
        v-else-if="section === 'policy'"
        :key="version"
        :managed="managed"
      />

      <SettingsAccountProfile v-else-if="section === 'account'" />

      <SettingsAboutFrame
        v-else
        :server-only="serverOnly"
      />
    </div>
  </div>
</template>
