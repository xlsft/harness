<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { ListDirectoryResponse } from '~/gen/harness/agent/v1/agent_pb'
import { useEnvironmentStore } from '~/stores/environment.store'

const props = defineProps<{ start: string }>()
const emit = defineEmits<{ pick: [path: string] }>()
const open = defineModel<boolean>('open', { required: true })
const environment = useEnvironmentStore()

const typed = ref<string>('')
const state = ref<{ listing?: ListDirectoryResponse, loading?: boolean, manual?: boolean, error?: string }>({})
let revision = 0

const methods = {
  async browse(path: string, select = false) {
    typed.value = path
    const request = ++revision
    state.value = { listing: state.value.listing, loading: true }
    try {
      const listing = await environment.listDirectory(path)
      if (request !== revision) return
      state.value = { listing }
      typed.value = listing.path
      if (select) methods.confirm(listing.path)
    } catch (error) {
      if (request !== revision) return
      const message = error instanceof Error ? error.message : String(error)
      const manual = /unimplemented/i.test(message)
      state.value = {
        manual,
        listing: state.value.listing,
        error: manual
          ? tt('This harness-client cannot browse folders yet. Update it, or type a path above.')
          : tt('Could not open this folder')
      }
    }
  },
  select() {
    if (!selection.value || state.value.loading) return
    const listed = !state.value.error && selection.value === state.value.listing?.path
    if (state.value.manual || listed) return methods.confirm(selection.value)
    return methods.browse(selection.value, true)
  },
  confirm(path: string) {
    emit('pick', path)
    open.value = false
  }
}

const selection = computed<string>(() => typed.value === state.value.listing?.path ? typed.value : typed.value.trim())
const entries = computed(() => {
  const listing = state.value.listing
  if (!listing) return []
  const prefix = listing.path.endsWith('/') ? listing.path : `${listing.path}/`
  return listing.entries.map(entry => ({ ...entry, path: prefix + entry.name }))
})

watch(typed, () => {
  if (!state.value.loading) return
  revision++
  state.value = { listing: state.value.listing }
}, { flush: 'sync' })

watch(open, (visible, _, cleanup) => {
  if (!visible) return
  typed.value = ''
  state.value = {}
  void methods.browse(props.start)
  cleanup(() => {
    revision++
  })
}, { immediate: true })
</script>

<template>
  <UiModal
    :open="open"
    :label="tt('Open folder…')"
    class="max-h-full w-full max-w-lg overflow-hidden bg-default text-xs"
    data-settings-controls
    @dismiss="open = false"
  >
    <header class="dialog-head">
      <h2 class="dialog-title">
        {{ tt('Open folder…') }}
      </h2>
      <UiIconButton
        icon="close"
        :label="tt('Close')"
        @click="open = false"
      />
    </header>
    <div class="dialog-body flex flex-col gap-3">
      <form
        class="flex items-center gap-2"
        @submit.prevent="methods.browse(typed)"
      >
        <UiInput
          v-model="typed"
          size="regular"
          icon="folder"
          spellcheck="false"
          :aria-label="tt('Path')"
          class="min-w-0 flex-1"
        />
        <UiKeys keys="enter" />
      </form>
      <div
        class="set-tile h-80 min-h-16 overflow-y-auto p-1"
        :aria-busy="!!state.loading"
      >
        <div
          v-if="state.loading"
          class="flex justify-center py-5"
        >
          <UiLoader variant="inline" />
        </div>
        <button
          v-if="state.listing?.parent"
          type="button"
          class="flex w-full items-center gap-2 rounded-control px-3 py-2 text-muted hover:bg-raised hover:text-strong"
          @click="methods.browse(state.listing.parent)"
        >
          <UiIcon
            name="arrow-left"
            :size="13"
          />..
        </button>
        <button
          v-for="entry in entries"
          :key="entry.path"
          type="button"
          class="flex w-full items-center gap-2 rounded-control px-3 py-2 text-left text-toned hover:bg-raised hover:text-strong"
          @click="methods.browse(entry.path)"
        >
          <UiIcon
            :name="entry.gitRepository ? 'branch' : 'folder'"
            :size="13"
            :class="entry.gitRepository ? 'text-accent' : 'text-muted'"
          />
          <span class="min-w-0 flex-1 truncate">{{ entry.name }}</span>
        </button>
        <div
          v-if="state.listing && !entries.length && !state.loading"
          class="p-5 text-center text-muted"
        >
          {{ tt('No subfolders') }}
        </div>
        <UiNotice
          v-if="state.error"
          class="mx-2.5 my-1.5"
          variant="error"
          appearance="outline"
        >
          {{ state.error }}
        </UiNotice>
      </div>
    </div>
    <div class="dialog-actions">
      <span class="min-w-0 flex-1 truncate text-muted">{{ selection }}</span>
      <UiButton
        size="md"
        @click="open = false"
      >
        {{ tt('Cancel') }}
      </UiButton>
      <UiButton
        size="md"
        variant="primary"
        :disabled="!selection || state.loading"
        @click="methods.select"
      >
        {{ tt('Use this folder') }}
      </UiButton>
    </div>
  </UiModal>
</template>
