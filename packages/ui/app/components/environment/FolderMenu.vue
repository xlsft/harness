<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Branch, RecentFolder } from '~/gen/harness/agent/v1/agent_pb'

const props = withDefaults(defineProps<{
  folders: RecentFolder[]
  side?: 'top' | 'bottom'
  cwd?: string
  branches?: Branch[]
  current?: string
  baseRef?: string
  worktree?: boolean
}>(), { branches: () => [] })
const emit = defineEmits<{ select: [path: string], browse: [], branch: [name: string] }>()

const open = defineModel<boolean>('open', { default: false })
const query = ref<string>('')
const branchOpen = ref<boolean>(false)
const shown = computed<RecentFolder[]>(() => {
  const q = query.value.toLowerCase()
  return props.folders.filter(f => !q || f.name.toLowerCase().includes(q) || f.path.toLowerCase().includes(q))
})

watch(open, (visible) => {
  if (visible) return
  query.value = ''
  branchOpen.value = false
})
</script>

<template>
  <UiMenu
    v-model:open="open"
    :label="tt('Folder')"
    :side="side"
    align="start"
    size="lg"
  >
    <template #trigger>
      <slot :open="open" />
    </template>
    <label class="flex items-center gap-2 border-b border-default px-2.5 py-1.5 text-muted">
      <UiIcon
        name="search"
        :size="13"
      />
      <input
        v-model="query"
        :placeholder="tt('Search folders')"
        class="min-w-0 flex-1 bg-transparent text-strong outline-none placeholder:text-muted"
        autofocus
      >
    </label>
    <UiMenuItem
      v-if="!query"
      role="menuitemradio"
      :checked="!cwd"
      :highlight="!cwd"
      :title="tt('The session gets a private folder of its own')"
      class="mt-1"
      @click="emit('select', '')"
    >
      <span class="min-w-0 truncate">{{ tt('No folder') }}</span>
    </UiMenuItem>
    <div class="px-2.5 pt-[5px] pb-0.5 text-[11px] text-muted">
      {{ tt('Recent') }}
    </div>
    <div class="max-h-[260px] overflow-y-auto">
      <UiMenuItem
        v-for="f in shown"
        :key="f.path"
        role="menuitemradio"
        :checked="f.path === cwd"
        :highlight="f.path === cwd"
        :title="f.path"
        :disabled="!f.exists"
        :class="{ 'opacity-50': !f.exists }"
        :value="f.gitBranch"
        value-class="shrink-0 text-[11px] text-muted"
        @click="f.exists && emit('select', f.path)"
      >
        <span class="min-w-0 truncate">{{ f.name }}</span>
      </UiMenuItem>
      <div
        v-if="!shown.length"
        class="px-2.5 py-1.5 text-muted"
      >
        {{ folders.length ? tt('No matches') : tt('No recent folders yet') }}
      </div>
    </div>
    <div class="my-1 h-px bg-line-strong" />
    <UiMenuItem
      icon="folder"
      @click="emit('browse')"
    >
      {{ tt('Open folder…') }}
    </UiMenuItem>
    <div class="my-1 h-px bg-line-strong" />
    <UiMenu
      v-model:open="branchOpen"
      :label="tt('Branch')"
      side="right"
    >
      <template #trigger>
        <UiMenuItem
          :disabled="!worktree || !branches.length"
          :title="worktree ? tt('Branch the worktree starts from') : tt('Turn on Worktree to start from another branch')"
          icon="branch"
          sub
          :value="(worktree && baseRef) || current || '—'"
          value-class="shrink-0 text-[11px] text-muted"
        >
          {{ tt('Branch') }}
        </UiMenuItem>
      </template>
      <UiMenuItem
        v-for="b in branches"
        :key="b.name"
        role="menuitemradio"
        :checked="b.name === (baseRef || current)"
        :highlight="b.name === (baseRef || current)"
        :value="b.name === current ? tt('current') : ''"
        value-class="shrink-0 text-[11px] text-muted"
        @click="emit('branch', b.name); branchOpen = false"
      >
        <span class="min-w-0 truncate">{{ b.name }}</span>
      </UiMenuItem>
    </UiMenu>
  </UiMenu>
</template>
