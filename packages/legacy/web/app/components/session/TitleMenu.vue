<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'

defineProps<{ title: string, row?: boolean, items: DropdownMenuItem[][], mode?: string, busy?: boolean, error?: string }>()
const emit = defineEmits<{ confirm: [] }>()
const open = defineModel<boolean>('open')
const input = defineModel<string>('input')
const dialog = defineModel<'rename' | 'delete'>('dialog')
</script>

<template>
  <component
    :is="row ? 'div' : 'h1'"
    :class="row ? 'shrink-0' : undefined"
    class="m-0 min-w-0 font-display text-sm font-semibold text-strong"
  >
    <UDropdownMenu
      :open="!!open"
      :items="items"
      :content="{ align: 'start', sideOffset: 6 }"
      :ui="{ content: 'min-w-52 max-w-72', item: 'py-1.5', itemLabel: 'truncate' }"
      @update:open="open = $event || undefined"
    >
      <template #permission-trailing>
        <span class="text-muted">{{ mode }}</span>
        <UiIcon
          name="right"
          :size="12"
        />
      </template>
      <button
        v-if="row"
        type="button"
        :aria-label="tt('More for {0}', [title])"
        :disabled="busy"
        class="flex size-5 items-center justify-center text-muted hover:bg-hover hover:text-strong md:opacity-0 md:group-hover/row:opacity-100 md:focus-visible:opacity-100 md:aria-expanded:opacity-100"
      >
        <UiIcon
          name="more"
          :size="13"
        />
      </button>
      <button
        v-else
        type="button"
        :title="title"
        :disabled="busy"
        class="flex max-w-full items-center gap-2 rounded-md px-1 py-1 hover:bg-hover focus-visible:outline-accent aria-expanded:bg-hover"
      >
        <span class="truncate">{{ title }}</span>
        <UiIcon
          :name="busy ? 'loading' : 'down'"
          :spin="busy"
          class="shrink-0 text-muted"
        />
      </button>
    </UDropdownMenu>
  </component>
  <UiModal
    v-if="dialog"
    open
    :label="dialog === 'rename' ? tt('Rename') : tt('Delete session')"
    class="w-full max-w-md bg-default"
    @dismiss="!busy && (dialog = undefined)"
  >
    <header class="dialog-head">
      <h2 class="dialog-title">
        {{ dialog === 'rename' ? tt('Rename') : tt('Delete session') }}
      </h2>
    </header>
    <div class="dialog-body">
      <p
        v-if="dialog === 'delete'"
        role="alert"
        class="mb-3 text-sm text-bad"
      >
        {{ tt('This permanently deletes the session. Sub-sessions stay.') }}
      </p>
      <label class="flex flex-col gap-2 text-sm">
        {{ dialog === 'rename' ? tt('Name') : tt('Type {0} to confirm.', [title]) }}
        <UiInput
          v-model="input"
          autofocus
          :disabled="busy"
          @keydown.enter.prevent="dialog === 'rename' && emit('confirm')"
        />
      </label>
      <p
        v-if="error"
        role="alert"
        class="text-sm text-bad"
      >
        {{ error }}
      </p>
    </div>
    <div class="dialog-actions">
      <UiButton
        :disabled="busy"
        @click="dialog = undefined"
      >
        {{ tt('Cancel') }}
      </UiButton>
      <UiButton
        :tone="dialog === 'delete' ? 'danger' : undefined"
        :disabled="busy || !input?.trim() || (dialog === 'delete' && input !== title)"
        @click="emit('confirm')"
      >
        {{ dialog === 'delete' ? tt('Delete') : tt('Rename') }}
      </UiButton>
    </div>
  </UiModal>
</template>
