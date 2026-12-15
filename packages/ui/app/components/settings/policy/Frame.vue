<script setup lang="ts">
import { usePolicyForm } from '~/composables/settings/usePolicyForm'
import type { ManagedPolicyView } from '~~/modules/rpc/runtime/types'

defineProps<{ managed?: ManagedPolicyView }>()

const { policy, choices, writable, saved, pending, error, submit } = usePolicyForm()
const label = 'flex flex-col gap-1 text-[11.5px] text-muted'
const CLOUD_LIMITS = [
  { key: 'cloudMaxSessionsPerUser', label: tt('Per user') },
  { key: 'cloudMaxSessionsPerGroup', label: tt('Per group') }
] as const
const VERSION_BOUNDS = [
  { key: 'minClientVersion', label: tt('Minimum'), placeholder: '0.2.0' },
  { key: 'maxClientVersion', label: tt('Maximum'), placeholder: '0.4.9' }
] as const
const RULES = [
  { key: 'denyRules', label: tt('Deny') },
  { key: 'askRules', label: tt('Ask') },
  { key: 'allowRules', label: tt('Allow') }
] as const
// Tool deferral: forced on, forced off, or each user's choice.
const DEFER_CHOICES = [
  { value: '', label: tt('Each user chooses') },
  { value: 'on', label: tt('Loaded on demand') },
  { value: 'off', label: tt('Always loaded') }
]
const deferChoice = computed({
  get: () => policy.value.deferBuiltinTools === null ? '' : policy.value.deferBuiltinTools ? 'on' : 'off',
  set: (v: string) => { policy.value.deferBuiltinTools = v === '' ? null : v === 'on' }
})
const RELEASE_CHANNELS = [
  { value: 'stable', label: tt('Stable') },
  { value: 'prerelease', label: tt('Prerelease') }
]
const RESTRICTIONS = [
  {
    key: 'externalSkillSearchDisabled', label: tt('Turn off external skill search'),
    description: tt('No search of public skill directories, on the server or on clients. Skills already installed from it stay until you block them.')
  },
  {
    key: 'pluginUiDisabled', label: tt('Turn off plugin panes'),
    description: tt('Plugins show no panes or status-bar items on any device. The rest of a plugin still runs as approved.')
  },
  {
    key: 'remoteStartsDisabled', label: tt('Turn off remote starts'),
    description: tt('No session starts on a machine from the phone, a chat app or another device, even where its owner allows it. Sessions already running stay.')
  },
  {
    key: 'chatAppsDisabled', label: tt('Turn off chat apps'),
    description: tt('Mentions and messages to the Slack app or the Telegram bots start and steer nothing; people get a short notice.')
  },
  {
    key: 'personalChatBotsDisabled', label: tt('Turn off personal chat bots'),
    description: tt('Nobody connects a Telegram bot of their own; the organization\'s bot still works.')
  },
  {
    key: 'pluginUiNetworkDisabled', label: tt('Keep plugin panes offline'),
    description: tt('Plugin panes reach no network, whatever their manifest declares and devices allowed.')
  }
] as const
</script>

<template>
  <UiSettingsSection
    :title="tt('Organization rules')"
    :description="tt('Rules an administrator sets for everyone on this server. They win over anything people set for themselves or in a project, on every device. The server also refuses providers and MCP servers they don\'t allow.')"
  >
    <UiNotice
      v-if="error"
      variant="error"
      appearance="outline"
      class="mb-3"
    >
      {{ error }}
    </UiNotice>

    <form
      v-if="choices"
      class="flex flex-col gap-3"
      :aria-label="tt('Organization rules')"
      @submit.prevent="submit"
    >
      <h3 class="m-0 mt-2 text-[12.5px] font-semibold text-strong">
        {{ tt('Permission rules') }}
      </h3>
      <p class="m-0 text-[12px] text-muted">
        {{ tt('One per line, in the settings syntax:') }} <code>Bash(rm:*)</code>, <code>Read</code>, <code>WebFetch(domain:example.com)</code>{{ tt('. Deny beats ask beats allow.') }}
      </p>
      <div class="grid grid-cols-3 gap-3 max-md:grid-cols-1">
        <label
          v-for="rule in RULES"
          :key="rule.key"
          :class="label"
        >
          {{ rule.label }}
          <UiTextarea
            v-model="policy[rule.key]"
            :disabled="!writable"
            spellcheck="false"
          />
        </label>
      </div>
      <UiSettingsRow
        :label="tt('Only these rules')"
        :description="tt('Rules in user, project and local settings are ignored.')"
      >
        <UiToggle
          v-model="policy.managedRulesOnly"
          :disabled="!writable"
          :label="tt('Only the organization\'s permission rules')"
        />
      </UiSettingsRow>

      <h3 class="m-0 mt-2 text-[12.5px] font-semibold text-strong">
        {{ tt('Sandbox') }}
      </h3>
      <UiSettingsRow
        :label="tt('Require the sandbox')"
        :description="tt('Nobody can turn it off. On a platform without a sandbox yet, commands are refused.')"
      >
        <UiToggle
          v-model="policy.sandboxRequired"
          :disabled="!writable"
          :label="tt('Require the sandbox')"
        />
      </UiSettingsRow>
      <UiSettingsRow
        :label="tt('Never outside it')"
        :description="tt('The way to run one command outside the sandbox is taken away.')"
      >
        <UiToggle
          v-model="policy.sandboxOutsideRefused"
          :disabled="!writable"
          :label="tt('Refuse running outside the sandbox')"
        />
      </UiSettingsRow>

      <h3 class="m-0 mt-2 text-[12.5px] font-semibold text-strong">
        {{ tt('Providers') }}
      </h3>
      <UiSettingsRow
        :label="tt('Only allowed providers')"
      >
        <template #description>
          <span class="set-desc">{{ tt('Provider or preset ids, one per line. On clients,') }} <code>local</code> {{ tt('allows local models and') }} <code>acp</code> {{ tt('or') }} <code>acp:&lt;id&gt;</code> {{ tt('external agents. An empty list allows none.') }}</span>
        </template>
        <UiToggle
          v-model="policy.restrictProviders"
          :disabled="!writable"
          :label="tt('Only allowed providers')"
        />
      </UiSettingsRow>
      <SettingsPolicyEntries
        v-if="policy.restrictProviders"
        v-model="policy.allowedProviders"
        :label="tt('Allowed providers')"
        :choices="choices.providers"
        :disabled="!writable"
      />
      <UiSettingsRow
        :label="tt('No personal providers')"
        :description="tt('People cannot add or use their own.')"
      >
        <UiToggle
          v-model="policy.personalProvidersDisabled"
          :disabled="!writable"
          :label="tt('No personal providers')"
        />
      </UiSettingsRow>

      <h3 class="m-0 mt-2 text-[12.5px] font-semibold text-strong">
        {{ tt('Always-on machines') }}
      </h3>
      <UiSettingsRow
        :label="tt('Only machines an admin added')"
        :description="tt('Nobody adds an always-on machine of their own. When the sandbox is required, these machines need one too.')"
      >
        <UiToggle
          v-model="policy.personalHostsDisabled"
          :disabled="!writable"
          :label="tt('Only machines an admin added')"
        />
      </UiSettingsRow>

      <h3 class="m-0 mt-2 text-[12.5px] font-semibold text-strong">
        {{ tt('Cloud sessions') }}
      </h3>
      <UiSettingsRow
        :label="tt('No cloud sessions')"
        :description="tt('Nobody these rules apply to can start a session in the cloud.')"
      >
        <UiToggle
          v-model="policy.cloudDisabled"
          :disabled="!writable"
          :label="tt('No cloud sessions')"
        />
      </UiSettingsRow>
      <UiSettingsRow
        :label="tt('Allow skipping permission checks in the cloud')"
        :description="tt('Off: a cloud session never runs without asking, whatever is chosen when it starts.')"
      >
        <UiToggle
          v-model="policy.cloudBypassPermissionsAllowed"
          :disabled="!writable"
          :label="tt('Allow skipping permission checks in the cloud')"
        />
      </UiSettingsRow>
      <UiSettingsRow
        :label="tt('Cloud sessions at once')"
        :description="tt('How many cloud sessions can be running at once, per user and per group. 0: no limit.')"
      >
        <div class="flex gap-2">
          <UiInput
            v-for="limit in CLOUD_LIMITS"
            :key="limit.key"
            v-model="policy[limit.key]"
            type="number"
            min="0"
            :disabled="!writable"
            :aria-label="limit.label"
            size="regular"
            class="w-16"
          />
        </div>
      </UiSettingsRow>
      <label :class="label">
        {{ tt('Hosts a cloud session may reach, one per line (example.com, *.example.com, example.com:8443). Empty: the package registries and your code hosts. Your server is always reachable.') }}
        <UiTextarea
          v-model="policy.cloudEgressAllow"
          :disabled="!writable"
        />
      </label>

      <h3 class="m-0 mt-2 text-[12.5px] font-semibold text-strong">
        {{ tt('MCP servers') }}
      </h3>
      <UiSettingsRow
        :label="tt('Only allowed servers')"
      >
        <template #description>
          <span class="set-desc">{{ tt('Names, one per line, at any scope, a repository\'s') }} <code>.mcp.json</code> {{ tt('included. An empty list allows none.') }}</span>
        </template>
        <UiToggle
          v-model="policy.restrictMcpServers"
          :disabled="!writable"
          :label="tt('Only allowed MCP servers')"
        />
      </UiSettingsRow>
      <SettingsPolicyEntries
        v-if="policy.restrictMcpServers"
        v-model="policy.allowedMcpServers"
        :label="tt('Allowed MCP servers')"
        :choices="choices.mcpServers"
        :disabled="!writable"
      />
      <UiSettingsRow
        :label="tt('Plugins only from allowed sources')"
      >
        <template #description>
          <span class="set-desc">{{ tt('One per line:') }} <code>owner/repo</code>, <code>owner/*</code>{{ tt(', a git or') }} <code>marketplace.json</code> {{ tt('URL, an absolute path,') }} <code>host:regexp</code> {{ tt('or') }} <code>path:regexp</code>{{ tt('. An empty list allows none. Clients check before a download and again when a plugin would load.') }}</span>
        </template>
        <UiToggle
          v-model="policy.restrictPluginSources"
          :disabled="!writable"
          :label="tt('Plugins only from allowed sources')"
        />
      </UiSettingsRow>
      <SettingsPolicyEntries
        v-if="policy.restrictPluginSources"
        v-model="policy.allowedPluginSources"
        :label="tt('Allowed plugin sources')"
        :disabled="!writable"
      />
      <SettingsPolicyEntries
        v-model="policy.blockedPluginSources"
        :label="tt('Blocked plugin sources')"
        :disabled="!writable"
      >
        {{ tt('The same forms, checked first.') }}
      </SettingsPolicyEntries>
      <SettingsPolicyEntries
        v-model="policy.distributedMarketplaces"
        :label="tt('Distributed marketplaces')"
        :disabled="!writable"
      >
        <code>name=source</code>{{ tt(', one per line: registered on every device.') }}
      </SettingsPolicyEntries>
      <SettingsPolicyEntries
        v-model="policy.distributedPlugins"
        :label="tt('Distributed plugins')"
        :disabled="!writable"
      >
        <code>name@marketplace</code>{{ tt(', one per line: fetched on every device and kept on. Each device still approves what runs on it.') }}
      </SettingsPolicyEntries>
      <SettingsPolicyEntries
        v-model="policy.blockedPlugins"
        :label="tt('Blocked plugins')"
        :disabled="!writable"
      >
        <code>name@marketplace</code>{{ tt(', one per line.') }}
      </SettingsPolicyEntries>

      <UiSettingsRow :label="tt('Only these skills')">
        <template #description>
          <span class="set-desc">{{ tt('One name per line;') }} <code>kit:*</code> {{ tt('names all of a plugin. An empty list allows none. Built-in commands aren\'t skills. Clients enforce it and show it as set by you.') }}</span>
        </template>
        <UiToggle
          v-model="policy.restrictSkills"
          :disabled="!writable"
          :label="tt('Only these skills')"
        />
      </UiSettingsRow>
      <SettingsPolicyEntries
        v-if="policy.restrictSkills"
        v-model="policy.allowedSkills"
        :label="tt('Allowed skills')"
        :disabled="!writable"
      />
      <SettingsPolicyEntries
        v-model="policy.blockedSkills"
        :label="tt('Blocked skills')"
        :disabled="!writable"
      >
        {{ tt('The same forms, checked first.') }}
      </SettingsPolicyEntries>
      <UiSettingsRow
        v-for="option in RESTRICTIONS"
        :key="option.key"
        :label="option.label"
        :description="option.description"
      >
        <UiToggle
          v-model="policy[option.key]"
          :disabled="!writable"
          :label="option.label"
        />
      </UiSettingsRow>

      <h3 class="m-0 mt-2 text-[12.5px] font-semibold text-strong">
        {{ tt('Tool definitions') }}
      </h3>
      <UiSettingsRow
        :label="tt('Rarely used tools')"
        :description="tt('Loaded on demand: smaller, cheaper requests, and one more step the first time an agent needs such a tool. Always loaded: every tool definition in every request. Applies to sessions opened afterwards.')"
      >
        <UiSelect
          v-model="deferChoice"
          :aria-label="tt('Rarely used tools')"
          :options="DEFER_CHOICES"
          :disabled="!writable"
        />
      </UiSettingsRow>

      <h3 class="m-0 mt-2 text-[12.5px] font-semibold text-strong">
        {{ tt('Client versions') }}
      </h3>
      <p class="m-0 text-[11.5px] text-muted">
        {{ tt('The versions of the app and harness-client people may run, as X.Y.Z. Outside them clients warn and keep working, and their updates go no further than the maximum. Empty: no bound.') }}
      </p>
      <div class="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
        <label
          v-for="bound in VERSION_BOUNDS"
          :key="bound.key"
          :class="label"
        >
          {{ bound.label }}
          <UiInput
            v-model.trim="policy[bound.key]"
            :disabled="!writable"
            :placeholder="bound.placeholder"
            spellcheck="false"
            size="regular"
            class="w-full bg-default font-mono"
          />
        </label>
      </div>

      <UiSettingsRow
        :label="tt('Release channel')"
        :description="tt('Stable offers only final releases. Prerelease offers the newest final or RC release by semver. Both respect the maximum version and never downgrade.')"
      >
        <UiSelect
          v-model="policy.releaseChannel"
          :aria-label="tt('Release channel')"
          :options="RELEASE_CHANNELS"
          :disabled="!writable"
        />
      </UiSettingsRow>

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
    <p
      v-else-if="!error"
      class="m-0 py-4 text-[12.5px] text-muted"
    >
      {{ tt('Loading…') }}
    </p>
  </UiSettingsSection>
</template>
