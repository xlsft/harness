<script setup lang="ts">
import { useHookSettings } from '~/composables/settings/useHookSettings'
import type { ConfiguredHookVM } from '~~/modules/rpc/runtime/types'

const { data: settings, failure, cwd } = useHookSettings()
const scope = computed<string>(() => cwd.value
  ? `What runs in ${cwd.value}. Files changed since the session opened apply from its next start.`
  : 'What runs whatever the folder. Open a session to see the hooks of its project too.')

const STATUS_LABEL: Record<ConfiguredHookVM['status'], string> = {
  active: 'Runs',
  disabled: 'Off',
  needs_workspace_trust: 'Folder not trusted',
  needs_device_trust: 'Not trusted here',
  blocked_by_policy: 'Blocked by policy',
  unsupported: 'Does not run'
}

function statusClass(h: ConfiguredHookVM) {
  if (h.status === 'active') return 'text-ok'
  return h.status === 'disabled' ? 'text-muted' : 'text-warn'
}
</script>

<template>
  <UiSettingsSection
    :title="tt('Hooks')"
  >
    <template #description>
      {{ tt('Programs your settings run at points of a session: they can refuse a tool call, rewrite its input, add context or keep the agent working. They are defined under') }} <code>hooks</code> {{ tt('in') }} <code>.harness/settings*.json</code> {{ tt('and your user settings, and run with your own rights, outside the sandbox. Sessions of an external ACP agent run none of these: that agent runs its own.') }}
    </template>
    <UiNotice
      v-if="failure || settings?.error"
      variant="error"
      appearance="outline"
      class="mb-3"
    >
      {{ failure || settings?.error }}
    </UiNotice>
    <UiSettingsToggle
      :model-value="settings?.enabled ?? true"
      :label="tt('Run hooks')"
      :description="tt('Saved to your account, so it applies on every machine, and to running sessions from their next hook. Hooks in an organization policy keep running.')"
      :disabled="!settings || settings.pending"
      @update:model-value="settings?.setEnabled($event)"
    />
    <h3 class="mt-5 mb-1 text-[12.5px] text-strong">
      {{ tt('Configured') }}
    </h3>
    <p class="set-sub">
      {{ scope }}
    </p>
    <p
      v-if="settings && !settings.hooks.length"
      class="m-0 text-[12px] text-muted"
    >
      {{ tt('No hooks are configured.') }}
    </p>
    <ul
      v-else
      class="m-0 flex list-none flex-col p-0"
    >
      <li
        v-for="(h, i) in settings?.hooks"
        :key="i"
        data-hook-row
      >
        <UiSettingsRow
          :label="h.matcher ? `${h.event} · ${h.matcher}` : h.event"
          variant="wide"
        >
          <template #description>
            <span class="set-desc break-all"><code>{{ h.command || h.handlerType }}</code></span>
            <span class="set-desc">
              {{ tt('{0} · {1} settings', [h.handlerType, h.source]) }}<template v-if="h.sourcePath">
                ({{ h.sourcePath }})
              </template><template v-if="h.timeoutSeconds">
                {{ tt('· {0} s', [h.timeoutSeconds]) }}
              </template><template v-if="h.async">
                {{ tt('· on its own') }}
              </template>
            </span>
            <span
              v-if="h.reason"
              class="set-desc"
            >{{ h.reason }}</span>
          </template>
          <div class="flex shrink-0 items-center gap-2 text-[12px]">
            <span :class="statusClass(h)">{{ STATUS_LABEL[h.status] }}</span>
            <UiButton
              v-if="h.status === 'needs_device_trust'"
              size="sm"
              :disabled="!h.trustHash || settings?.trusting.has(h.trustHash)"
              @click="settings?.trust(h)"
            >
              {{ tt('Trust on this machine') }}
            </UiButton>
          </div>
        </UiSettingsRow>
      </li>
    </ul>
  </UiSettingsSection>
</template>
