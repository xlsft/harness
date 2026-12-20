<script setup lang="ts">
import { useSessionCommands } from '~/composables/session/useSidebarMenu'
import type { SessionState } from '~/lib/session/types'

const props = withDefaults(defineProps<{
  session: SessionState
  // Listed under its parent (a fork).
  sub?: boolean
  // How many sub-sessions it has (any depth), for the archive and delete wording.
  children?: number
}>(), { sub: false, children: 0 })
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ rename: [] }>()

const { commands, openTargets, exportTargets } = useSessionCommands(props, () => emit('rename'))
</script>

<template>
  <SessionRowMenu
    v-model:open="open"
    kind="session"
    :label="session.meta.title"
    :folder="!session.meta.remote && !sub && !session.meta.noFolder && session.meta.cwd.trim() ? session.meta.cwd : undefined"
    :commands="commands"
  >
    <template #leading="{ run }">
      <UiMenu
        v-if="sub && openTargets.length"
        :label="tt('Open in')"
        :submenu="{ icon: 'external' }"
      >
        <UiMenuItem
          v-for="t in openTargets"
          :key="t.label"
          @click="run(t.run)"
        >
          {{ t.label }}
        </UiMenuItem>
      </UiMenu>
    </template>
    <template #default="{ run }">
      <UiMenuItem
        v-for="item in exportTargets"
        :key="item.label"
        icon="download"
        @click="run(item.run)"
      >
        {{ item.label }}
      </UiMenuItem>
      <div class="my-1 h-px bg-line-strong" />
    </template>
  </SessionRowMenu>
</template>
