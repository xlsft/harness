<script setup lang="ts">
const props = defineProps<{ serverOnly?: boolean, disabled?: boolean }>()
const emit = defineEmits<{ create: [], navigate: [to: string], close: [] }>()
const moreOpen = defineModel<boolean>('open')
const route = useRoute()
const NuxtLink = resolveComponent('NuxtLink')

const nav = [
  { label: tt('Artifacts'), icon: 'copy' as const, to: '/artifacts' },
  { label: tt('Scheduled'), icon: 'clock' as const, to: '/scheduled' },
  { label: tt('Extensions'), icon: 'sliders' as const, to: '/extensions' }
].filter(item => !props.serverOnly || item.to !== '/scheduled')
// Under More, a dropdown: pages people open less often. The row reads as current while one of them is open.
const more = [
  { label: tt('Inbox'), icon: 'chat' as const, to: '/inbox' },
  { label: tt('Issues'), icon: 'tasks' as const, to: '/issues', beta: true },
  { label: tt('Knowledge'), icon: 'page' as const, to: '/knowledge', beta: true }
]
function navigate(to: string) {
  moreOpen.value = false
  emit('navigate', props.serverOnly ? to.slice(1) : to)
}

function isCurrent(to: string) {
  return props.serverOnly ? route.query.page === to.slice(1) : route.path.startsWith(to)
}
const moreCurrent = computed<boolean>(() => more.some(i => isCurrent(i.to)))
</script>

<template>
  <div class="flex flex-col border-b border-default px-[5px] pb-1.5">
    <slot />
    <button
      type="button"
      :disabled="disabled"
      class="nav-row px-[9px] hover:bg-hover text-strong"
      @click="emit('create')"
    >
      <UiIcon name="plus" />{{ tt('New session') }}<span class="flex-1" /><UiKeys
        keys="meta+n"
      />
    </button>
    <component
      :is="NuxtLink"
      v-for="item in nav"
      :key="item.label"
      :to="serverOnly ? { query: { ...route.query, page: item.to.slice(1) } } : item.to"
      class="nav-row px-[9px] hover:bg-hover"
      :class="isCurrent(item.to) ? 'nav-row-current' : ''"
      :aria-current="isCurrent(item.to) ? 'page' : undefined"
      @click="emit('close')"
    >
      <UiIcon :name="item.icon" />{{ item.label }}
    </component>
    <UiMenu
      v-model:open="moreOpen"
      :label="tt('More')"
      side="right"
      align="start"
    >
      <template #trigger>
        <button
          type="button"
          class="nav-row px-[9px] text-left hover:bg-hover"
          :class="[moreCurrent ? 'nav-row-current' : '', moreOpen ? 'bg-hover' : '']"
          data-sidebar-more
        >
          <UiIcon name="more" />{{ tt('More') }}<span class="flex-1" /><UiIcon
            name="right"
            :size="11"
            class="text-muted"
          />
        </button>
      </template>
      <UiMenuItem
        v-for="item in more"
        :key="item.to"
        :icon="item.icon"
        :active="isCurrent(item.to)"
        :value="item.beta ? tt('Beta') : undefined"
        value-class="rounded-chip border border-accent px-1 text-[10px] leading-[14px] text-accent"
        @click="navigate(item.to)"
      >
        {{ item.label }}
      </UiMenuItem>
    </UiMenu>
  </div>
</template>
