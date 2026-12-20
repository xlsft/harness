<script setup lang="ts">
import { computed, ref } from 'vue'
import type { AccessMember } from '~/lib/settings/access'

const props = defineProps<{ label: string, members: readonly AccessMember[] }>()
const selected = defineModel<string[]>({ required: true })
const state = ref<{ query?: string }>({})
const matches = computed<AccessMember[]>(() => {
  const query = state.value.query?.trim().toLowerCase()
  return props.members.filter(member => !query || member.name.toLowerCase().includes(query) || member.username?.toLowerCase().includes(query) || member.email?.toLowerCase().includes(query))
})

const first = computed(() => props.members.find(member => member.id === selected.value[0]))

function toggle(id: string) {
  selected.value = selected.value.includes(id) ? selected.value.filter(item => item !== id) : [...selected.value, id]
}
</script>

<template>
  <div class="dialog-field">
    <span>{{ label }}</span>
    <UPopover
      :content="{ side: 'bottom', align: 'start', sideOffset: 4 }"
      @update:open="state.query = undefined"
    >
      <button
        type="button"
        :aria-label="label"
        class="flex h-8 w-full min-w-0 items-center gap-2 border border-accented bg-default px-2.5 text-left text-[12.5px] font-normal hover:border-line focus-visible:border-accent"
      >
        <span
          class="min-w-0 flex-1 truncate"
          :class="selected.length ? 'text-strong' : 'text-muted'"
        >{{ first?.name || first?.email || selected[0] || tt('Choose…') }}</span>
        <span
          v-if="selected.length > 1"
          class="text-xs text-muted"
        >+{{ selected.length - 1 }}</span>
        <UiIcon
          name="down"
          :size="12"
          class="shrink-0 text-muted"
        />
      </button>
      <template #content>
        <div class="flex max-h-[min(300px,var(--reka-popover-content-available-height))] w-(--reka-popover-trigger-width) min-w-[220px] flex-col overflow-hidden border border-accented bg-hover text-[12.5px]">
          <UiInput
            v-model="state.query"
            icon="search"
            variant="menu"
            size="regular"
            class="shrink-0"
            :placeholder="tt('Filter')"
            :aria-label="tt('Filter options')"
          />
          <div
            role="group"
            :aria-label="label"
            class="max-h-60 overflow-y-auto overscroll-contain py-1"
          >
            <SettingsCheckSwitch
              v-for="member in matches"
              :key="member.id"
              :label="member.name || member.email || member.id"
              :checked="selected.includes(member.id)"
              class="min-h-8 w-full px-2.5 text-left hover:bg-raised"
              @toggle="toggle(member.id)"
            >
              <span class="truncate">{{ member.name || member.email || member.id }}{{ member.username ? ' · ' + member.username : '' }}</span>
            </SettingsCheckSwitch>
            <p
              v-if="!matches.length"
              class="px-2.5 py-2 text-muted"
            >
              {{ tt('No matches') }}
            </p>
          </div>
        </div>
      </template>
    </UPopover>
  </div>
</template>
