<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Virtualizer } from 'virtua/vue'
import { useFilesStore } from '~/stores/files.store'
import { useConnectionStore } from '~/stores/connection.store'
import type { DiffBaseChoice, DiffBases, DiffBranch } from '~/lib/files/sessionDiff'

const props = defineProps<{ sessionId: string, remote: boolean, title: string, base: DiffBaseChoice }>()
const emit = defineEmits<{ pick: [choice: DiffBaseChoice] }>()
const workspace = useFilesStore()
const connection = useConnectionStore()
const bases = ref<DiffBases>()
const state = ref<{ open?: boolean, submenu?: 'ref' | 'commits', filter?: string }>({})

function pickBase(choice: DiffBaseChoice) {
  state.value = {}
  emit('pick', choice)
}

const branches = computed<DiffBranch[]>(() => {
  const filter = state.value.filter?.trim().toLowerCase()
  return (bases.value?.branches ?? []).filter(branch => !filter || branch.name.toLowerCase().includes(filter))
})

watch([() => props.sessionId, () => props.remote, () => connection.version], () => {
  bases.value = undefined
  state.value = {}
}, { flush: 'sync' })

watch(() => state.value.open, async (open, _, onCleanup) => {
  state.value.submenu = undefined
  state.value.filter = undefined
  if (!open || props.remote || !connection.version) return
  let active = true
  onCleanup(() => {
    active = false
  })
  try {
    const result = await workspace.listBases(props.sessionId)
    if (active) bases.value = result
  } catch {
    // Keep the last choices for this repository.
  }
}, { flush: 'sync' })
</script>

<template>
  <UiMenu
    v-model:open="state.open"
    :label="tt('Compare with')"
    align="start"
    size="lg"
  >
    <template #trigger>
      <button
        type="button"
        :aria-label="tt('Compare with')"
        class="flex min-w-0 items-center gap-1.5 px-1.5 py-1 font-display text-[13px] text-strong hover:bg-hover"
        :class="state.open && 'bg-hover'"
      >
        <span class="truncate">{{ title }}</span>
        <UiIcon
          name="down"
          :size="12"
          class="shrink-0 text-muted"
        />
      </button>
    </template>
    <UiMenuItem
      role="menuitemradio"
      :checked="base.kind === 'all'"
      :value="bases?.defaultLabel ? `vs ${bases.defaultLabel}` : undefined"
      reserve
      @click="pickBase({ kind: 'all' })"
    >
      {{ tt('All changes') }}
    </UiMenuItem>
    <UiMenuItem
      v-if="bases?.inGit"
      role="menuitemradio"
      :checked="base.kind === 'uncommitted'"
      reserve
      @click="pickBase({ kind: 'uncommitted' })"
    >
      {{ tt('Uncommitted changes') }}
    </UiMenuItem>
    <template v-if="bases?.inGit">
      <div class="my-1 h-px bg-line-strong" />
      <UPopover
        :open="state.submenu === 'ref'"
        :content="{ side: 'right', align: 'start', sideOffset: 4 }"
        @update:open="state.submenu = $event ? 'ref' : undefined"
      >
        <UiMenuItem
          sub
          :value="base.kind === 'ref' ? base.ref : bases.defaultLabel"
        >
          {{ tt('Compare against') }}
        </UiMenuItem>
        <template #content>
          <div class="flex max-h-[320px] w-[260px] flex-col border border-accented bg-hover text-[12.5px]">
            <UiInput
              v-model="state.filter"
              variant="plain"
              :aria-label="tt('Filter branches')"
              :placeholder="tt('Filter branches')"
              class="border-b border-default px-2"
            />
            <div class="min-h-0 flex-1 overflow-y-auto py-1">
              <Virtualizer
                v-slot="{ item: b }"
                :data="branches"
              >
                <UiMenuItem
                  :key="b.name"
                  role="menuitemradio"
                  :checked="base.kind === 'ref' && base.ref === b.name"
                  reserve
                  @click="pickBase({ kind: 'ref', ref: b.name })"
                >
                  {{ b.name }}
                </UiMenuItem>
              </Virtualizer>
            </div>
          </div>
        </template>
      </UPopover>
      <UPopover
        :open="state.submenu === 'commits'"
        :content="{ side: 'right', align: 'start', sideOffset: 4 }"
        @update:open="state.submenu = $event ? 'commits' : undefined"
      >
        <UiMenuItem
          sub
          :value="String(bases.commits.length)"
          :disabled="!bases.commits.length"
        >
          {{ tt('Commits') }}
        </UiMenuItem>
        <template #content>
          <div class="h-[320px] max-h-[60vh] w-[340px] overflow-y-auto border border-accented bg-hover py-1 text-[12.5px]">
            <Virtualizer
              v-slot="{ item: c }"
              :data="bases.commits"
            >
              <UiMenuItem
                :key="c.sha"
                role="menuitemradio"
                :checked="base.kind === 'commit' && base.sha === c.sha"
                :value="c.sha.slice(0, 7)"
                reserve
                @click="pickBase({ kind: 'commit', sha: c.sha })"
              >
                <span class="block max-w-[210px] truncate">{{ c.subject }}</span>
              </UiMenuItem>
            </Virtualizer>
          </div>
        </template>
      </UPopover>
    </template>
  </UiMenu>
</template>
