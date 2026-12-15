<script setup lang="ts">
// What the organization imposes on this user, as the client merged it. Read only: there is nothing to change here.
import type { ManagedPolicyView } from '~~/modules/rpc/runtime/types'

defineProps<{ policy: ManagedPolicyView }>()
</script>

<template>
  <dl
    v-if="policy.active"
    :aria-label="tt('Set by your administrator')"
    class="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 border border-default px-3 py-3 text-[12px]"
  >
    <template v-if="policy.denyRules.length">
      <dt class="text-muted">
        {{ tt('Denied') }}
      </dt><dd class="m-0 font-mono text-toned">
        {{ policy.denyRules.join(', ') }}
      </dd>
    </template>
    <template v-if="policy.askRules.length">
      <dt class="text-muted">
        {{ tt('Always asks') }}
      </dt><dd class="m-0 font-mono text-toned">
        {{ policy.askRules.join(', ') }}
      </dd>
    </template>
    <template v-if="policy.allowRules.length">
      <dt class="text-muted">
        {{ tt('Allowed') }}
      </dt><dd class="m-0 font-mono text-toned">
        {{ policy.allowRules.join(', ') }}
      </dd>
    </template>
    <template v-if="policy.managedRulesOnly">
      <dt class="text-muted">
        {{ tt('Your rules') }}
      </dt><dd class="m-0 text-toned">
        {{ tt('Ignored: only these rules count.') }}
      </dd>
    </template>
    <template v-if="policy.disabledModes.length">
      <dt class="text-muted">
        {{ tt('Modes off') }}
      </dt><dd class="m-0 text-toned">
        {{ policy.disabledModes.join(', ') }}
      </dd>
    </template>
    <template v-if="policy.sandboxRequired || policy.sandboxOutsideRefused">
      <dt class="text-muted">
        {{ tt('Sandbox') }}
      </dt><dd class="m-0 text-toned">
        {{ [policy.sandboxRequired ? 'required' : '', policy.sandboxOutsideRefused ? 'no running outside it' : ''].filter(Boolean).join(', ') }}
      </dd>
    </template>
    <template v-if="policy.restrictProviders">
      <dt class="text-muted">
        {{ tt('Providers') }}
      </dt><dd class="m-0 text-toned">
        {{ policy.allowedProviders.join(', ') || 'none' }}
      </dd>
    </template>
    <template v-if="policy.personalProvidersDisabled">
      <dt class="text-muted">
        {{ tt('Personal providers') }}
      </dt><dd class="m-0 text-toned">
        {{ tt('Not allowed.') }}
      </dd>
    </template>
    <template v-if="policy.restrictSkills || policy.blockedSkills.length || policy.externalSkillSearchDisabled">
      <dt class="text-muted">
        {{ tt('Skills') }}
      </dt><dd class="m-0 text-toned">
        <template v-if="policy.restrictSkills">
          {{ tt('Only {0}.', [policy.allowedSkills.join(', ') || 'none']) }}
        </template>
        <template v-if="policy.blockedSkills.length">
          {{ tt('Blocked: {0}.', [policy.blockedSkills.join(', ')]) }}
        </template>
        <template v-if="policy.externalSkillSearchDisabled">
          {{ tt('External skill search is off.') }}
        </template>
      </dd>
    </template>
    <template v-if="policy.pluginUiDisabled || policy.pluginUiNetworkDisabled">
      <dt class="text-muted">
        {{ tt('Plugin panes') }}
      </dt><dd class="m-0 text-toned">
        {{ policy.pluginUiDisabled ? tt('Off.') : tt('No network.') }}
      </dd>
    </template>
    <template v-if="policy.remoteStartsDisabled || policy.chatAppsDisabled">
      <dt class="text-muted">
        {{ tt('Remote starts') }}
      </dt><dd class="m-0 text-toned">
        <template v-if="policy.remoteStartsDisabled">
          {{ tt('Remote starts are off.') }}
        </template>
        <template v-if="policy.chatAppsDisabled">
          {{ tt('Chat apps are off.') }}
        </template>
      </dd>
    </template>
    <template v-if="policy.localModelsDisabled">
      <dt class="text-muted">
        {{ tt('Local models') }}
      </dt><dd class="m-0 text-toned">
        {{ tt('Not allowed.') }}
      </dd>
    </template>
    <template v-if="policy.restrictMcpServers">
      <dt class="text-muted">
        {{ tt('MCP servers') }}
      </dt><dd class="m-0 text-toned">
        {{ policy.allowedMcpServers.join(', ') || 'none' }}
      </dd>
    </template>
    <template v-if="policy.deferBuiltinTools !== undefined">
      <dt class="text-muted">
        {{ tt('Rarely used tools') }}
      </dt><dd class="m-0 text-toned">
        {{ policy.deferBuiltinTools ? tt('Loaded on demand.') : tt('Always loaded.') }}
      </dd>
    </template>
    <template v-if="policy.minClientVersion || policy.maxClientVersion">
      <dt class="text-muted">
        {{ tt('Client versions') }}
      </dt><dd class="m-0 tabular-nums text-toned">
        {{ policy.minClientVersion && policy.maxClientVersion ? tt('{0} to {1}', [policy.minClientVersion, policy.maxClientVersion]) : policy.minClientVersion ? tt('{0} or newer', [policy.minClientVersion]) : tt('Up to {0}', [policy.maxClientVersion]) }}
      </dd>
    </template>
  </dl>
  <p
    v-else
    class="m-0 text-[12px] text-muted"
  >
    {{ tt('Your administrator has set nothing here.') }}
  </p>
</template>
