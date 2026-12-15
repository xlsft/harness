<script setup lang="ts">
import { useSettingsAction } from '~/composables/settings/useSettingsAction'

// Settings > Hooks: the switch that turns hooks off (a user preference, synced) and a read-only list of what is configured for
// the open session or the levels that do not depend on a folder. The client works out whether each runs; trusting what the
// server delivered is a choice of this device and never syncs.
import type { ConfiguredHookVM } from '~~/modules/rpc/runtime/types'

const deviceStore = useDeviceStore()
const preferences = usePreferencesStore()
const store = useSessionStore()

const hooks = ref<ConfiguredHookVM[]>([])
const enabled = ref(true)
const loaded = ref(false)
const { error, run } = useSettingsAction()
const trusting = ref('')

// Sessions of an external agent run no hooks of ours: their folder's list says what a session of this client would run.
const session = computed(() => store.current?.meta)
const scope = computed(() => session.value?.cwd
  ? `What runs in ${session.value.cwd}. Files changed since the session opened apply from its next start.`
  : 'What runs whatever the folder. Open a session to see the hooks of its project too.')

function runAndRefresh(action: () => Promise<unknown>) {
  return run(async () => {
    await action()
    if (!deviceStore.connected) return
    hooks.value = await deviceStore.listHooks({ sessionId: session.value?.id, cwd: session.value?.cwd })
  })
}

onMounted(async () => {
  if (!deviceStore.connected) return
  loaded.value = await runAndRefresh(async () => {
    enabled.value = (await preferences.read()).hooksEnabled
  })
})

async function save(hooksEnabled: boolean) {
  if (!deviceStore.connected) return
  const previous = enabled.value
  enabled.value = hooksEnabled
  const saved = await runAndRefresh(async () => {
    enabled.value = (await preferences.update({ hooksEnabled })).hooksEnabled
  })
  if (!saved) enabled.value = previous
}

async function trust({ trustHash }: ConfiguredHookVM) {
  if (!deviceStore.connected) return
  trusting.value = trustHash
  await runAndRefresh(() => deviceStore.setHooksTrust(trustHash, true))
  trusting.value = ''
}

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
      v-if="error"
      variant="error"
      appearance="outline"
      class="mb-3"
    >
      {{ error }}
    </UiNotice>
    <UiSettingsToggle
      :model-value="enabled"
      :label="tt('Run hooks')"
      :description="tt('Saved to your account, so it applies on every machine, and to running sessions from their next hook. Hooks in an organization policy keep running.')"
      :disabled="!loaded"
      @update:model-value="save"
    />
    <h3 class="mt-5 mb-1 text-[12.5px] text-strong">
      {{ tt('Configured') }}
    </h3>
    <p class="set-sub">
      {{ scope }}
    </p>
    <p
      v-if="loaded && !hooks.length"
      class="m-0 text-[12px] text-muted"
    >
      {{ tt('No hooks are configured.') }}
    </p>
    <ul
      v-else
      class="m-0 flex list-none flex-col p-0"
    >
      <li
        v-for="(h, i) in hooks"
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
              :disabled="trusting === h.trustHash"
              @click="trust(h)"
            >
              {{ tt('Trust on this machine') }}
            </UiButton>
          </div>
        </UiSettingsRow>
      </li>
    </ul>
  </UiSettingsSection>
</template>
