<script setup lang="ts">
import type { ChatKind } from '~/lib/remote/types'

const integrations = [
  { id: 'slack', label: tt('Slack') },
  { id: 'telegram', label: tt('Telegram') }
] as const
const configured = ref<Partial<Record<ChatKind, boolean | null>>>({})
const available = computed(() => integrations.filter(item => configured.value[item.id] === false))
const adding = ref<ChatKind | 'choose'>()
</script>

<template>
  <UiSettingsSection
    :title="tt('Chat apps')"
    :description="tt('Start sessions from Slack or Telegram and follow progress, approve actions and read replies in the same conversation.')"
  >
    <div class="mt-2 flex flex-col gap-3">
      <div class="flex items-center justify-between gap-3">
        <div>
          <h3 class="text-[13px] font-semibold text-strong">
            {{ tt('Integrations') }}
          </h3>
          <p class="set-desc mt-1">
            {{ tt('Connect one bot per app for everyone on this server.') }}
          </p>
        </div>
        <SettingsAddButton
          v-if="available.length"
          :label="tt('Add integration')"
          @click="adding = 'choose'"
        />
      </div>
      <SettingsLoader
        v-if="integrations.some(item => configured[item.id] === undefined)"
        inline
      />
      <p
        v-else-if="available.length === integrations.length"
        class="set-tile m-0 p-5 text-center text-[12.5px] text-muted"
      >
        {{ tt('No integrations connected.') }}
      </p>
      <SettingsChatEditor
        v-for="item in integrations"
        :key="item.id"
        :provider="item.id"
        :adding="adding === item.id"
        @loaded="configured[item.id] = $event"
        @close="adding = undefined"
        @back="adding = 'choose'"
      />
    </div>
    <SettingsAddDialog
      v-if="adding === 'choose'"
      :title="tt('Add integration')"
      @close="adding = undefined"
    >
      <SettingsProviderEntry
        v-for="item in available"
        :key="item.id"
        :logo="item.id"
        :name="item.label"
        @click="adding = item.id"
      />
    </SettingsAddDialog>
  </UiSettingsSection>
</template>
