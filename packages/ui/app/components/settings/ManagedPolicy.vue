<script setup lang="ts">
// Settings > Managed policy: the layer an administrator sets and clients obey, above every user, project and local setting.
// Admins edit it, auditors read it, and everyone else sees what applies to them as the client merged it (UserPreferences).
import { emptyManagedPolicy, lines, type ManagedPolicy, type ManagedPolicyState } from '~/lib/enterprise/types'
import type { ManagedPolicyView } from '~~/modules/rpc/runtime/types'

const enterpriseStore = useEnterpriseStore()
const preferences = usePreferencesStore()
const access = useAccess()
const canRead = computed(() => access.can('policy.read'))
const writable = computed(() => access.can('policy.write'))

const state = ref<ManagedPolicyState | null>(null)
const policy = ref<ManagedPolicy>(emptyManagedPolicy())
const allow = ref('')
const ask = ref('')
const deny = ref('')
const providers = ref('')
const servers = ref('')
const pluginAllowed = ref('')
const pluginBlocked = ref('')
const pluginMarkets = ref('')
const pluginsOn = ref('')
const pluginsOff = ref('')
const skillsAllowed = ref('')
const skillsBlocked = ref('')
const cloudEgress = ref('')
const view = ref<ManagedPolicyView | null>(null)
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
const error = ref('')
const saved = ref(false)

function message(e: unknown) {
  return e instanceof Error ? e.message.replace(/^\[\w+\]\s*/, '') : String(e)
}

function show(s: ManagedPolicyState) {
  state.value = s
  policy.value = { ...s.policy }
  allow.value = s.policy.allowRules.join('\n')
  ask.value = s.policy.askRules.join('\n')
  deny.value = s.policy.denyRules.join('\n')
  providers.value = s.policy.allowedProviders.join('\n')
  servers.value = s.policy.allowedMcpServers.join('\n')
  pluginAllowed.value = s.policy.allowedPluginSources.join('\n')
  pluginBlocked.value = s.policy.blockedPluginSources.join('\n')
  pluginMarkets.value = s.policy.distributedMarketplaces.join('\n')
  pluginsOn.value = s.policy.distributedPlugins.join('\n')
  pluginsOff.value = s.policy.blockedPlugins.join('\n')
  skillsAllowed.value = s.policy.allowedSkills.join('\n')
  skillsBlocked.value = s.policy.blockedSkills.join('\n')
  cloudEgress.value = s.policy.cloudEgressAllow.join('\n')
}

onMounted(async () => {
  await access.load()
  try {
    if (canRead.value) show(await enterpriseStore.getManagedPolicy())
    else view.value = (await preferences.read()).managedPolicy ?? null
  } catch (e) {
    error.value = message(e)
  }
})

async function save() {
  saved.value = false
  try {
    show(await enterpriseStore.setManagedPolicy({
      ...policy.value,
      allowRules: lines(allow.value),
      askRules: lines(ask.value),
      denyRules: lines(deny.value),
      allowedProviders: lines(providers.value),
      allowedMcpServers: lines(servers.value),
      allowedPluginSources: lines(pluginAllowed.value),
      blockedPluginSources: lines(pluginBlocked.value),
      distributedMarketplaces: lines(pluginMarkets.value),
      distributedPlugins: lines(pluginsOn.value),
      blockedPlugins: lines(pluginsOff.value),
      allowedSkills: lines(skillsAllowed.value),
      blockedSkills: lines(skillsBlocked.value),
      cloudEgressAllow: lines(cloudEgress.value),
      cloudMaxSessionsPerUser: Math.max(0, Math.round(Number(policy.value.cloudMaxSessionsPerUser) || 0)),
      cloudMaxSessionsPerGroup: Math.max(0, Math.round(Number(policy.value.cloudMaxSessionsPerGroup) || 0))
    }))
    error.value = ''
    saved.value = true
  } catch (e) {
    error.value = message(e)
  }
}

function addProvider(id: string) {
  if (!lines(providers.value).includes(id)) providers.value = [...lines(providers.value), id].join('\n')
}

function addServer(id: string) {
  if (!lines(servers.value).includes(id)) servers.value = [...lines(servers.value), id].join('\n')
}

const area = 'min-h-[72px] w-full resize-y border border-accented bg-default px-2 py-1.5 font-mono text-[12px] text-strong outline-none focus:border-accent disabled:opacity-60'
const label = 'flex flex-col gap-1 text-[11.5px] text-muted'
const input = 'h-8 w-full border border-accented bg-default px-2 font-mono text-[12px] text-strong outline-none focus:border-accent disabled:opacity-60'
</script>

<template>
  <div class="flex flex-col">
    <h2 class="set-h">
      {{ tt('Organization rules') }}
    </h2>
    <p class="set-sub">
      {{ tt('Rules an administrator sets for everyone on this server. They win over anything people set for themselves or in a project, on every device. The server also refuses providers and MCP servers they don\'t allow.') }}
    </p>
    <p
      v-if="error"
      role="alert"
      class="m-0 mb-3 border border-bad px-3 py-2 text-[12px] text-bad"
    >
      {{ error }}
    </p>

    <form
      v-if="state"
      class="flex flex-col gap-3"
      :aria-label="tt('Organization rules')"
      @submit.prevent="save"
    >
      <h3 class="m-0 mt-2 text-[12.5px] font-semibold text-strong">
        {{ tt('Permission rules') }}
      </h3>
      <p class="m-0 text-[12px] text-muted">
        {{ tt('One per line, in the settings syntax:') }} <code>Bash(rm:*)</code>, <code>Read</code>, <code>WebFetch(domain:example.com)</code>{{ tt('. Deny beats ask beats allow.') }}
      </p>
      <div class="grid grid-cols-3 gap-3 max-md:grid-cols-1">
        <label :class="label">{{ tt('Deny') }}
          <textarea
            v-model="deny"
            :disabled="!writable"
            spellcheck="false"
            :class="area"
          />
        </label>
        <label :class="label">{{ tt('Ask') }}
          <textarea
            v-model="ask"
            :disabled="!writable"
            spellcheck="false"
            :class="area"
          />
        </label>
        <label :class="label">{{ tt('Allow') }}
          <textarea
            v-model="allow"
            :disabled="!writable"
            spellcheck="false"
            :class="area"
          />
        </label>
      </div>
      <div class="set-row">
        <div class="set-label">
          <span>{{ tt('Only these rules') }}</span>
          <span class="set-desc">{{ tt('Rules in user, project and local settings are ignored.') }}</span>
        </div>
        <UiToggle
          v-model="policy.managedRulesOnly"
          :disabled="!writable"
          :label="tt('Only the organization\'s permission rules')"
        />
      </div>

      <h3 class="m-0 mt-2 text-[12.5px] font-semibold text-strong">
        {{ tt('Sandbox') }}
      </h3>
      <div class="set-row">
        <div class="set-label">
          <span>{{ tt('Require the sandbox') }}</span>
          <span class="set-desc">{{ tt('Nobody can turn it off. On a platform without a sandbox yet, commands are refused.') }}</span>
        </div>
        <UiToggle
          v-model="policy.sandboxRequired"
          :disabled="!writable"
          :label="tt('Require the sandbox')"
        />
      </div>
      <div class="set-row">
        <div class="set-label">
          <span>{{ tt('Never outside it') }}</span>
          <span class="set-desc">{{ tt('The way to run one command outside the sandbox is taken away.') }}</span>
        </div>
        <UiToggle
          v-model="policy.sandboxOutsideRefused"
          :disabled="!writable"
          :label="tt('Refuse running outside the sandbox')"
        />
      </div>

      <h3 class="m-0 mt-2 text-[12.5px] font-semibold text-strong">
        {{ tt('Providers') }}
      </h3>
      <div class="set-row">
        <div class="set-label">
          <span>{{ tt('Only allowed providers') }}</span>
          <span class="set-desc">{{ tt('Provider or preset ids, one per line. On clients,') }} <code>local</code> {{ tt('allows local models and') }} <code>acp</code> {{ tt('or') }} <code>acp:&lt;id&gt;</code> {{ tt('external agents. An empty list allows none.') }}</span>
        </div>
        <UiToggle
          v-model="policy.restrictProviders"
          :disabled="!writable"
          :label="tt('Only allowed providers')"
        />
      </div>
      <template v-if="policy.restrictProviders">
        <textarea
          v-model="providers"
          :aria-label="tt('Allowed providers')"
          :disabled="!writable"
          spellcheck="false"
          :class="area"
        />
        <div
          v-if="writable && state.providers.length"
          class="flex flex-wrap gap-1"
        >
          <UiButton
            v-for="c in state.providers"
            :key="c.id"
            size="xs"
            @click="addProvider(c.id)"
          >
            + {{ c.label }}
          </UiButton>
        </div>
      </template>
      <div class="set-row">
        <div class="set-label">
          <span>{{ tt('No personal providers') }}</span>
          <span class="set-desc">{{ tt('People cannot add or use their own.') }}</span>
        </div>
        <UiToggle
          v-model="policy.personalProvidersDisabled"
          :disabled="!writable"
          :label="tt('No personal providers')"
        />
      </div>

      <h3 class="m-0 mt-2 text-[12.5px] font-semibold text-strong">
        {{ tt('Always-on machines') }}
      </h3>
      <div class="set-row">
        <div class="set-label">
          <span>{{ tt('Only machines an admin added') }}</span>
          <span class="set-desc">{{ tt('Nobody adds an always-on machine of their own. When the sandbox is required, these machines need one too.') }}</span>
        </div>
        <UiToggle
          v-model="policy.personalHostsDisabled"
          :disabled="!writable"
          :label="tt('Only machines an admin added')"
        />
      </div>

      <h3 class="m-0 mt-2 text-[12.5px] font-semibold text-strong">
        {{ tt('Cloud sessions') }}
      </h3>
      <div class="set-row">
        <div class="set-label">
          <span>{{ tt('No cloud sessions') }}</span>
          <span class="set-desc">{{ tt('Nobody these rules apply to can start a session in the cloud.') }}</span>
        </div>
        <UiToggle
          v-model="policy.cloudDisabled"
          :disabled="!writable"
          :label="tt('No cloud sessions')"
        />
      </div>
      <div class="set-row">
        <div class="set-label">
          <span>{{ tt('Allow skipping permission checks in the cloud') }}</span>
          <span class="set-desc">{{ tt('Off: a cloud session never runs without asking, whatever is chosen when it starts.') }}</span>
        </div>
        <UiToggle
          v-model="policy.cloudBypassPermissionsAllowed"
          :disabled="!writable"
          :label="tt('Allow skipping permission checks in the cloud')"
        />
      </div>
      <div class="set-row">
        <div class="set-label">
          <span>{{ tt('Cloud sessions at once') }}</span>
          <span class="set-desc">{{ tt('How many cloud sessions can be running at once, per user and per group. 0: no limit.') }}</span>
        </div>
        <div class="flex gap-2">
          <input
            v-model.number="policy.cloudMaxSessionsPerUser"
            type="number"
            min="0"
            :disabled="!writable"
            :aria-label="tt('Per user')"
            class="h-8 w-16 border border-accented bg-default px-2 text-[12px] text-strong outline-none focus:border-accent"
          >
          <input
            v-model.number="policy.cloudMaxSessionsPerGroup"
            type="number"
            min="0"
            :disabled="!writable"
            :aria-label="tt('Per group')"
            class="h-8 w-16 border border-accented bg-default px-2 text-[12px] text-strong outline-none focus:border-accent"
          >
        </div>
      </div>
      <label :class="label">
        {{ tt('Hosts a cloud session may reach, one per line (example.com, *.example.com, example.com:8443). Empty: the package registries and your code hosts. Your server is always reachable.') }}
        <textarea
          v-model="cloudEgress"
          :disabled="!writable"
          :class="area"
        />
      </label>

      <h3 class="m-0 mt-2 text-[12.5px] font-semibold text-strong">
        {{ tt('MCP servers') }}
      </h3>
      <div class="set-row">
        <div class="set-label">
          <span>{{ tt('Only allowed servers') }}</span>
          <span class="set-desc">{{ tt('Names, one per line, at any scope, a repository\'s') }} <code>.mcp.json</code> {{ tt('included. An empty list allows none.') }}</span>
        </div>
        <UiToggle
          v-model="policy.restrictMcpServers"
          :disabled="!writable"
          :label="tt('Only allowed MCP servers')"
        />
      </div>
      <template v-if="policy.restrictMcpServers">
        <textarea
          v-model="servers"
          :aria-label="tt('Allowed MCP servers')"
          :disabled="!writable"
          spellcheck="false"
          :class="area"
        />
        <div
          v-if="writable && state.mcpServers.length"
          class="flex flex-wrap gap-1"
        >
          <UiButton
            v-for="c in state.mcpServers"
            :key="c.id"
            size="xs"
            @click="addServer(c.id)"
          >
            + {{ c.label }}
          </UiButton>
        </div>
      </template>
      <div class="set-row">
        <div class="set-label">
          <span>{{ tt('Plugins only from allowed sources') }}</span>
          <span class="set-desc">{{ tt('One per line:') }} <code>owner/repo</code>, <code>owner/*</code>{{ tt(', a git or') }} <code>marketplace.json</code> {{ tt('URL, an absolute path,') }} <code>host:regexp</code> {{ tt('or') }} <code>path:regexp</code>{{ tt('. An empty list allows none. Clients check before a download and again when a plugin would load.') }}</span>
        </div>
        <UiToggle
          v-model="policy.restrictPluginSources"
          :disabled="!writable"
          :label="tt('Plugins only from allowed sources')"
        />
      </div>
      <textarea
        v-if="policy.restrictPluginSources"
        v-model="pluginAllowed"
        :aria-label="tt('Allowed plugin sources')"
        :disabled="!writable"
        spellcheck="false"
        :class="area"
      />
      <div class="set-label mt-2">
        <span>{{ tt('Blocked plugin sources') }}</span>
        <span class="set-desc">{{ tt('The same forms, checked first.') }}</span>
      </div>
      <textarea
        v-model="pluginBlocked"
        :aria-label="tt('Blocked plugin sources')"
        :disabled="!writable"
        spellcheck="false"
        :class="area"
      />
      <div class="set-label mt-2">
        <span>{{ tt('Distributed marketplaces') }}</span>
        <span class="set-desc"><code>name=source</code>{{ tt(', one per line: registered on every device.') }}</span>
      </div>
      <textarea
        v-model="pluginMarkets"
        :aria-label="tt('Distributed marketplaces')"
        :disabled="!writable"
        spellcheck="false"
        :class="area"
      />
      <div class="set-label mt-2">
        <span>{{ tt('Distributed plugins') }}</span>
        <span class="set-desc"><code>name@marketplace</code>{{ tt(', one per line: fetched on every device and kept on. Each device still approves what runs on it.') }}</span>
      </div>
      <textarea
        v-model="pluginsOn"
        :aria-label="tt('Distributed plugins')"
        :disabled="!writable"
        spellcheck="false"
        :class="area"
      />
      <div class="set-label mt-2">
        <span>{{ tt('Blocked plugins') }}</span>
        <span class="set-desc"><code>name@marketplace</code>{{ tt(', one per line.') }}</span>
      </div>
      <textarea
        v-model="pluginsOff"
        :aria-label="tt('Blocked plugins')"
        :disabled="!writable"
        spellcheck="false"
        :class="area"
      />

      <div class="flex items-center justify-between gap-4">
        <div class="set-label">
          <span>{{ tt('Only these skills') }}</span>
          <span class="set-desc">{{ tt('One name per line;') }} <code>kit:*</code> {{ tt('names all of a plugin. An empty list allows none. Built-in commands aren\'t skills. Clients enforce it and show it as set by you.') }}</span>
        </div>
        <UiToggle
          v-model="policy.restrictSkills"
          :disabled="!writable"
          :label="tt('Only these skills')"
        />
      </div>
      <textarea
        v-if="policy.restrictSkills"
        v-model="skillsAllowed"
        :aria-label="tt('Allowed skills')"
        :disabled="!writable"
        spellcheck="false"
        :class="area"
      />
      <div class="set-label mt-2">
        <span>{{ tt('Blocked skills') }}</span>
        <span class="set-desc">{{ tt('The same forms, checked first.') }}</span>
      </div>
      <textarea
        v-model="skillsBlocked"
        :aria-label="tt('Blocked skills')"
        :disabled="!writable"
        spellcheck="false"
        :class="area"
      />
      <div class="flex items-center justify-between gap-4">
        <div class="set-label">
          <span>{{ tt('Turn off external skill search') }}</span>
          <span class="set-desc">{{ tt('No search of public skill directories, on the server or on clients. Skills already installed from it stay until you block them.') }}</span>
        </div>
        <UiToggle
          v-model="policy.externalSkillSearchDisabled"
          :disabled="!writable"
          :label="tt('Turn off external skill search')"
        />
      </div>
      <div class="flex items-center justify-between gap-4">
        <div class="set-label">
          <span>{{ tt('Turn off plugin panes') }}</span>
          <span class="set-desc">{{ tt('Plugins show no panes or status-bar items on any device. The rest of a plugin still runs as approved.') }}</span>
        </div>
        <UiToggle
          v-model="policy.pluginUiDisabled"
          :disabled="!writable"
          :label="tt('Turn off plugin panes')"
        />
      </div>
      <div class="flex items-center justify-between gap-4">
        <div class="set-label">
          <span>{{ tt('Turn off remote starts') }}</span>
          <span class="set-desc">{{ tt('No session starts on a machine from the phone, a chat app or another device, even where its owner allows it. Sessions already running stay.') }}</span>
        </div>
        <UiToggle
          v-model="policy.remoteStartsDisabled"
          :disabled="!writable"
          :label="tt('Turn off remote starts')"
        />
      </div>
      <div class="flex items-center justify-between gap-4">
        <div class="set-label">
          <span>{{ tt('Turn off chat apps') }}</span>
          <span class="set-desc">{{ tt('Mentions and messages to the Slack app or the Telegram bots start and steer nothing; people get a short notice.') }}</span>
        </div>
        <UiToggle
          v-model="policy.chatAppsDisabled"
          :disabled="!writable"
          :label="tt('Turn off chat apps')"
        />
      </div>
      <div class="flex items-center justify-between gap-4">
        <div class="set-label">
          <span>{{ tt('Turn off personal chat bots') }}</span>
          <span class="set-desc">{{ tt('Nobody connects a Telegram bot of their own; the organization\'s bot still works.') }}</span>
        </div>
        <UiToggle
          v-model="policy.personalChatBotsDisabled"
          :disabled="!writable"
          :label="tt('Turn off personal chat bots')"
        />
      </div>
      <div class="flex items-center justify-between gap-4">
        <div class="set-label">
          <span>{{ tt('Keep plugin panes offline') }}</span>
          <span class="set-desc">{{ tt('Plugin panes reach no network, whatever their manifest declares and devices allowed.') }}</span>
        </div>
        <UiToggle
          v-model="policy.pluginUiNetworkDisabled"
          :disabled="!writable"
          :label="tt('Keep plugin panes offline')"
        />
      </div>

      <h3 class="m-0 mt-2 text-[12.5px] font-semibold text-strong">
        {{ tt('Tool definitions') }}
      </h3>
      <div class="set-row">
        <div class="set-label">
          <span>{{ tt('Rarely used tools') }}</span>
          <span class="set-desc">{{ tt('Loaded on demand: smaller, cheaper requests, and one more step the first time an agent needs such a tool. Always loaded: every tool definition in every request. Applies to sessions opened afterwards.') }}</span>
        </div>
        <UiSelect
          v-model="deferChoice"
          :aria-label="tt('Rarely used tools')"
          :options="DEFER_CHOICES"
          :disabled="!writable"
        />
      </div>

      <h3 class="m-0 mt-2 text-[12.5px] font-semibold text-strong">
        {{ tt('Client versions') }}
      </h3>
      <p class="m-0 text-[11.5px] text-muted">
        {{ tt('The versions of the app and harness-client people may run, as X.Y.Z. Outside them clients warn and keep working, and their updates go no further than the maximum. Empty: no bound.') }}
      </p>
      <div class="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
        <label :class="label">
          {{ tt('Minimum') }}
          <input
            v-model.trim="policy.minClientVersion"
            :disabled="!writable"
            placeholder="0.2.0"
            spellcheck="false"
            :class="input"
          >
        </label>
        <label :class="label">
          {{ tt('Maximum') }}
          <input
            v-model.trim="policy.maxClientVersion"
            :disabled="!writable"
            placeholder="0.4.9"
            spellcheck="false"
            :class="input"
          >
        </label>
      </div>

      <div class="set-row">
        <div class="set-label">
          <span>{{ tt('Release channel') }}</span>
          <span class="set-desc">{{ tt('Stable offers only final releases. Prerelease offers the newest final or RC release by semver. Both respect the maximum version and never downgrade.') }}</span>
        </div>
        <UiSelect
          v-model="policy.releaseChannel"
          :aria-label="tt('Release channel')"
          :options="RELEASE_CHANNELS"
          :disabled="!writable"
        />
      </div>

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
        >
          {{ tt('Save') }}
        </UiButton>
      </div>
    </form>

    <SettingsManagedNotice
      v-else-if="view"
      :policy="view"
    />
    <p
      v-else-if="!error"
      class="m-0 py-4 text-[12.5px] text-muted"
    >
      {{ tt('Loading…') }}
    </p>
  </div>
</template>
