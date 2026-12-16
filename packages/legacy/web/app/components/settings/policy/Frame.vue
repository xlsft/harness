<script setup lang="ts">
import { usePolicyForm } from '~/composables/settings/usePolicyForm'
import PolicySections from './Sections.vue'
import { POLICY_CLOUD_LIMITS, POLICY_PLUGIN_LISTS, POLICY_RULES } from '~/lib/enterprise/policy'
import type { ManagedPolicyView } from '~~/modules/rpc/runtime/types'

defineProps<{ managed?: ManagedPolicyView }>()

const { policy, choices, writable, saved, pending, error, load, submit } = usePolicyForm()
const VERSION_BOUNDS = [
  { key: 'minClientVersion', label: tt('Minimum'), placeholder: '0.2.0' },
  { key: 'maxClientVersion', label: tt('Maximum'), placeholder: '0.4.9' }
] as const
// Tool deferral: forced on, forced off, or each user's choice.
const DEFER_CHOICES = [
  { value: '', label: tt('Each user chooses') },
  { value: 'on', label: tt('Loaded on demand') },
  { value: 'off', label: tt('Always loaded') }
]
const RELEASE_CHANNELS = [
  { value: 'stable', label: tt('Stable') },
  { value: 'prerelease', label: tt('Prerelease') }
]
</script>

<template>
  <UiSettingsSection
    :title="tt('Organization rules')"
    :description="tt('Set boundaries for all users and projects. Server rules override personal and project settings on every device.')"
  >
    <UiNotice
      v-if="error"
      variant="error"
      appearance="outline"
      class="mb-3"
    >
      {{ error }}
      <template
        v-if="!choices"
        #actions
      >
        <UiButton
          size="md"
          :disabled="pending"
          @click="load"
        >
          {{ tt('Retry') }}
        </UiButton>
      </template>
    </UiNotice>

    <form
      v-if="choices"
      class="flex flex-col gap-3"
      :aria-label="tt('Organization rules')"
      @submit.prevent="submit"
    >
      <PolicySections
        v-model="policy"
        :writable="writable"
      >
        <template #permissions>
          <p class="m-0 text-[12px] text-muted">
            {{ tt('One per line, in the settings syntax:') }} <code>Bash(rm:*)</code>, <code>Read</code>, <code>WebFetch(domain:example.com)</code>{{ tt('. Deny beats ask beats allow.') }}
          </p>
          <div class="set-tile grid p-4 grid-cols-3 gap-3 max-md:grid-cols-1">
            <UiField
              v-for="rule in POLICY_RULES"
              :key="rule.key"
              v-model="policy[rule.key]"
              :label="rule.label"
              multiline
              size="regular"
              :disabled="!writable"
            />
          </div>
        </template>

        <template #providers>
          <SettingsPolicyEntries
            v-model:restricted="policy.restrictProviders"
            v-model="policy.allowedProviders"
            :label="tt('Allowed providers')"
            :choices="choices.providers"
            :restriction="tt('Only allowed providers')"
            :disabled="!writable"
          >
            {{ tt('Provider or preset ids, one per line. On clients,') }} <code>local</code> {{ tt('allows local models and') }} <code>acp</code> {{ tt('or') }} <code>acp:&lt;id&gt;</code> {{ tt('external agents. An empty list allows none.') }}
          </SettingsPolicyEntries>
        </template>

        <template #limits>
          <UiSettingsRow
            :label="tt('Cloud sessions at once')"
            :description="tt('Set how many sessions can run at the same time. Use 0 for unlimited sessions.')"
          >
            <div class="flex gap-2">
              <label
                v-for="limit in POLICY_CLOUD_LIMITS"
                :key="limit.key"
                class="flex flex-col gap-1 text-xs text-muted"
              >
                {{ limit.label }}
                <UiInput
                  v-model="policy[limit.key]"
                  type="number"
                  min="0"
                  :disabled="!writable"
                  :aria-label="limit.label"
                  size="regular"
                  class="w-28 shrink-0 tabular-nums"
                />
              </label>
            </div>
          </UiSettingsRow>
          <div class="set-tile p-4">
            <label class="flex flex-col gap-2">
              <span class="text-[13px] font-medium text-strong">{{ tt('Allowed hosts') }}</span>
              <span class="set-desc">{{ tt('Enter one host per line. Leave blank to allow package registries and your code hosts. This server is always reachable.') }}</span>
              <UiTextarea
                v-model="policy.cloudEgressAllow"
                :aria-label="tt('Allowed hosts')"
                placeholder="example.com&#10;*.example.com&#10;example.com:8443"
                :disabled="!writable"
                spellcheck="false"
              />
            </label>
          </div>
        </template>

        <template #extensions>
          <SettingsPolicyEntries
            v-model:restricted="policy.restrictMcpServers"
            v-model="policy.allowedMcpServers"
            :label="tt('Allowed MCP servers')"
            :choices="choices.mcpServers"
            :restriction="tt('Only allowed servers')"
            :toggle-label="tt('Only allowed MCP servers')"
            :disabled="!writable"
          >
            {{ tt('Names, one per line, at any scope, a repository\'s') }} <code>.mcp.json</code> {{ tt('included. An empty list allows none.') }}
          </SettingsPolicyEntries>
          <SettingsPolicyEntries
            v-model:restricted="policy.restrictPluginSources"
            v-model="policy.allowedPluginSources"
            :label="tt('Allowed plugin sources')"
            :restriction="tt('Plugins only from allowed sources')"
            :disabled="!writable"
          >
            {{ tt('One per line:') }} <code>owner/repo</code>, <code>owner/*</code>{{ tt(', a git or') }} <code>marketplace.json</code> {{ tt('URL, an absolute path,') }} <code>host:regexp</code> {{ tt('or') }} <code>path:regexp</code>{{ tt('. An empty list allows none. Clients check before a download and again when a plugin would load.') }}
          </SettingsPolicyEntries>
          <SettingsPolicyEntries
            v-for="list in POLICY_PLUGIN_LISTS"
            :key="list.key"
            v-model="policy[list.key]"
            :label="list.label"
            :disabled="!writable"
          >
            <code v-if="list.example">{{ list.example }}</code>{{ list.description }}
          </SettingsPolicyEntries>

          <SettingsPolicyEntries
            v-model:restricted="policy.restrictSkills"
            v-model="policy.allowedSkills"
            :label="tt('Allowed skills')"
            :restriction="tt('Only these skills')"
            :disabled="!writable"
          >
            {{ tt('One name per line;') }} <code>kit:*</code> {{ tt('names all of a plugin. An empty list allows none. Built-in commands aren\'t skills. Clients enforce it and show it as set by you.') }}
          </SettingsPolicyEntries>
          <SettingsPolicyEntries
            v-model="policy.blockedSkills"
            :label="tt('Blocked skills')"
            :disabled="!writable"
          >
            {{ tt('The same forms, checked first.') }}
          </SettingsPolicyEntries>
        </template>

        <template #tools>
          <UiSettingsSelect
            v-model="policy.deferBuiltinTools"
            :label="tt('Rarely used tools')"
            :description="tt('Loaded on demand: smaller, cheaper requests, and one more step the first time an agent needs such a tool. Always loaded: every tool definition in every request. Applies to sessions opened afterwards.')"
            :options="DEFER_CHOICES"
            :disabled="!writable"
          />
        </template>

        <template #versions>
          <p class="m-0 text-[11.5px] text-muted">
            {{ tt('Use X.Y.Z to set the supported version range. Other versions show a warning and keep working. Updates stop at the maximum. Leave either end blank to skip that limit.') }}
          </p>
          <div class="set-tile grid p-4 grid-cols-2 gap-3 max-sm:grid-cols-1">
            <UiField
              v-for="bound in VERSION_BOUNDS"
              :key="bound.key"
              v-model.trim="policy[bound.key]"
              :label="bound.label"
              :disabled="!writable"
              :placeholder="bound.placeholder"
              spellcheck="false"
              class="font-mono"
            />
          </div>

          <UiSettingsSelect
            v-model="policy.releaseChannel"
            :label="tt('Release channel')"
            :description="tt('Stable offers only final releases. Prerelease offers the newest final or RC release by semver. Both respect the maximum version and never downgrade.')"
            :options="RELEASE_CHANNELS"
            :disabled="!writable"
          />
        </template>
      </PolicySections>

      <div
        v-if="writable"
        class="flex items-center justify-end gap-3"
      >
        <span
          v-if="saved"
          role="status"
          class="text-[12px] text-ok"
        >{{ tt('Saved. Clients pick it up from their sync feed; sessions already open apply rules from their next start.') }}</span>
        <UiButton
          size="md"
          variant="primary"
          type="submit"
          :disabled="pending"
        >
          {{ tt('Save') }}
        </UiButton>
      </div>
    </form>

    <SettingsPolicyNotice
      v-else-if="managed && !pending && !error"
      :policy="managed"
    />
    <SettingsLoader v-else-if="!error" />
  </UiSettingsSection>
</template>
