<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useSidebarMenu, type SidebarCommand } from '~/composables/session/useSidebarMenu'
import { useActionConfirmation } from '~/composables/settings/useActionConfirmation'

const props = defineProps<{
  kind: 'session' | 'group'
  label: string
  folder?: string
  commands?: SidebarCommand[]
}>()
const open = defineModel<boolean>('open', { default: false })
const { run, folderActions } = useSidebarMenu(open, props.kind, () => props.folder ?? '')
const { confirming, confirmAction } = useActionConfirmation()
const trigger = ref<HTMLButtonElement | null>(null)

// The sidebar can mount a column and a slide-over. Only the visible trigger owns the menu.
const shown = computed({
  get: () => open.value && !!trigger.value?.offsetParent,
  set: (value: boolean) => { open.value = value }
})

function activate(item: SidebarCommand) {
  if (item.disabled) return
  if (item.confirmation && !confirmAction(item.key)) return
  return run(item.run)
}

function onKey(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing || event.repeat || event.metaKey || event.ctrlKey || event.altKey) return
  const item = props.commands?.find(command => command.shortcut === event.key.toUpperCase())
  if (!item) return
  event.preventDefault()
  void activate(item)
}

watch(shown, (visible, _, cleanup) => {
  confirming.value = ''
  if (!visible || !props.commands) return
  document.addEventListener('keydown', onKey)
  cleanup(() => document.removeEventListener('keydown', onKey))
})
</script>

<template>
  <UiMenu
    v-model:open="shown"
    :label="label"
    align="start"
  >
    <template #trigger>
      <button
        ref="trigger"
        type="button"
        :aria-label="tt('More for {0}', [label])"
        class="flex size-5 shrink-0 items-center justify-center text-muted hover:bg-hover hover:text-strong"
        :class="[
          open ? 'flex bg-hover text-strong' : 'hidden',
          kind === 'group' ? 'group-hover/head:flex' : 'group-hover/row:flex'
        ]"
        @click.stop.prevent
      >
        <UiIcon
          name="more"
          :size="13"
        />
      </button>
    </template>
    <slot
      name="leading"
      :run="run"
    />
    <template v-if="folder !== undefined">
      <UiMenuItem
        v-for="item in folderActions"
        :key="item.icon"
        :icon="item.icon"
        @click="run(item.run)"
      >
        {{ item.label }}
      </UiMenuItem>
      <div class="my-1 h-px bg-line-strong" />
    </template>
    <slot :run="run" />
    <template
      v-for="item in commands"
      :key="item.key"
    >
      <div
        v-if="item.divider"
        class="my-1 h-px bg-line-strong"
      />
      <UiMenuItem
        :icon="item.icon"
        :value="item.shortcut"
        :title="item.title"
        :disabled="item.disabled"
        :danger="!!item.confirmation"
        @click="activate(item)"
      >
        {{ confirming === item.key ? item.confirmation : item.label }}
      </UiMenuItem>
    </template>
  </UiMenu>
</template>
