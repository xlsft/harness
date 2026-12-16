<script setup lang="ts">
import { proxyRefs } from 'vue'
import { useSettingsRead } from '~/composables/settings/useSettingsRead'
import { useSubmissionLock } from '~/composables/forms/useFormSubmission'
import { useSettingsAction } from '~/composables/settings/useSettingsAction'

// Settings > General > Permission modes: one row per mode in the client's order. Everyone picks the mode new
// sessions start with ("default", kept in this browser with the other new-session defaults); admins also switch
// modes on or off for everyone on the server (AdminService permission mode policy, enforced by every client).
// A disabled mode is dimmed and cannot be the default; Ask can never be disabled. Everything saves at once.
import type { IconName } from '~~/modules/ui/utils/icons'
import type { PermissionModeName } from '~/lib/session/types'

const usersStore = useUsersStore()
const store = useSessionStore()
const { prefs, save } = useSessionDefaults()

const ICONS: Record<PermissionModeName, IconName> = {
  default: 'question',
  accept_edits: 'edit',
  plan: 'list',
  auto: 'ai',
  dont_ask: 'stop',
  bypass: 'warn'
}

const rows = computed(() => MODE_ORDER.map(k => MODES.find(m => m.key === k) ?? DONT_ASK_MODE))
const isOff = (k: PermissionModeName) => store.disabledModes.includes(k)
// The saved default, or the first allowed mode when the policy disables it.
const defaultMode = computed(() => fitMode(prefs.value.mode ?? 'auto', store.disabledModes))

// Only administrators can read the policy. Other users keep the modes from Initialize.
const { data: admin } = useSettingsRead(async (current) => {
  await usersStore.loadModePolicy()
  const { pending, run: submit } = useSubmissionLock()
  const { error, run } = useSettingsAction()

  function setAllowed(key: PermissionModeName, allowed: boolean) {
    if (!current() || key === 'default') return
    const disabled = store.disabledModes
    const next = allowed ? disabled.filter(mode => mode !== key) : [...disabled, key]
    return submit(() => run(() => usersStore.saveModePolicy(next)))
  }

  return proxyRefs({ pending, error, setAllowed })
})
</script>

<template>
  <UiSettingsSection
    class="mb-6"
    :title="tt('Permission modes')"
  >
    <template #description>
      {{ tt('How much the agent may do without asking. New sessions start in the default one.') }}
      <template v-if="admin">
        {{ tt('Allowed switches a mode on or off for everyone on this server.') }}
      </template>
    </template>
    <UiNotice
      v-if="admin?.error"
      variant="error"
      appearance="outline"
      class="mb-3"
    >
      {{ admin.error }}
    </UiNotice>
    <div class="overflow-hidden border border-default">
      <div
        v-for="(m, i) in rows"
        :key="m.key"
        class="flex items-center gap-3 px-3 py-2.5"
        :class="{ 'border-t border-default': i > 0 }"
      >
        <span
          aria-hidden="true"
          class="flex size-7 shrink-0 items-center justify-center border border-line text-[11px] bg-raised"
          :class="isOff(m.key) ? 'text-dimmed' : 'text-strong'"
        ><UiIcon
          :name="ICONS[m.key]"
          :size="14"
        /></span>
        <span
          class="flex min-w-0 flex-1 flex-col gap-0.5"
          :class="{ 'opacity-50': isOff(m.key) }"
        >
          <span
            class="text-[12.5px]"
            :class="m.cls"
          >{{ m.label }}</span>
          <span class="truncate text-[11.5px] text-muted">{{ m.detail }}</span>
        </span>
        <span
          v-if="isOff(m.key)"
          class="text-[11px] text-dimmed"
        >{{ tt('Disabled by your admin') }}</span>
        <button
          v-else
          type="button"
          role="radio"
          :aria-checked="defaultMode === m.key"
          :aria-label="tt('Start new sessions in {0} mode', [m.label])"
          class="flex shrink-0 items-center gap-1.5 text-[11px]"
          :class="defaultMode === m.key ? 'text-strong' : 'text-muted hover:text-strong'"
          @click="save('mode', m.key)"
        >
          <span
            class="flex size-3.5 items-center justify-center border"
            :class="defaultMode === m.key ? 'border-accent bg-accent' : 'border-accented'"
          ><UiIcon
            v-if="defaultMode === m.key"
            name="check"
            :size="10"
            class="text-strong"
          /></span>
          {{ tt('default') }}
        </button>
        <span
          v-if="admin"
          class="flex shrink-0 items-center gap-1.5 text-[11px] text-muted"
          :title="m.key === 'default' ? tt('Ask is always allowed') : undefined"
        >
          {{ tt('allowed') }}
          <UiToggle
            :model-value="!isOff(m.key)"
            :disabled="m.key === 'default' || admin.pending"
            :label="tt('Allow {0} mode for everyone', [m.label])"
            @update:model-value="admin.setAllowed(m.key, $event)"
          />
        </span>
      </div>
    </div>
  </UiSettingsSection>
</template>
