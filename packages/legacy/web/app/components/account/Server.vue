<script setup lang="ts">
import { ref, watch } from 'vue'
import { useAccountSwitcher } from '~/composables/account/useAccountSession'

const open = ref(false)
const server = ref<string>()
const { desktop, host, canOpen, choices, managed, state: switching, switchTo, openServer } = useAccountSwitcher(open)

watch(open, () => {
  server.value = undefined
})
</script>

<template>
  <UiMenu
    v-model:open="open"
    :label="tt('Server')"
    size="lg"
    side="top"
  >
    <template #trigger>
      <UiIconButton
        icon="server"
        :label="tt('Server')"
        :tooltip="host || tt('Server')"
        :pressed="open"
      />
    </template>
    <div class="truncate px-2.5 py-1 text-xs text-muted">
      {{ host || tt('Server') }}
    </div>
    <UiMenuItem
      v-if="canOpen"
      icon="arrow-up-right"
      @click="openServer"
    >
      {{ tt('Open in browser') }}
    </UiMenuItem>
    <template v-if="desktop">
      <div
        v-if="!managed && choices.length"
        role="group"
        :aria-label="tt('Accounts')"
      >
        <button
          v-for="a in choices"
          :key="a.server + a.email"
          type="button"
          role="menuitemradio"
          :aria-checked="a.current"
          :disabled="switching.pending || a.current"
          class="flex w-full items-center gap-2 px-[9px] py-1.5 text-left enabled:hover:bg-raised disabled:cursor-default"
          @click="switchTo(a.server)"
        >
          <UiAvatar
            :name="a.alias || a.name || a.email"
            :seed="a.email"
          />
          <span class="flex min-w-0 flex-1 flex-col">
            <span
              class="truncate text-strong"
              :title="a.alias || a.name || a.email"
            >{{ a.alias || a.name || a.email }}</span>
            <span
              v-if="a.alias"
              class="truncate text-xs text-muted"
            >{{ a.email }}</span>
            <span
              v-else
              class="truncate text-xs text-muted"
            >{{ a.name ? `${a.email} · ${a.host}` : a.host }}</span>
          </span>
          <UiIcon
            v-if="a.current"
            name="check"
            :size="14"
            class="shrink-0 text-accent"
          />
        </button>
      </div>
      <form
        v-if="!managed"
        class="px-[9px] py-1"
        @submit.prevent="switchTo(server ?? '')"
      >
        <input
          v-model="server"
          type="text"
          inputmode="url"
          spellcheck="false"
          autocomplete="url"
          :disabled="switching.pending"
          :aria-label="tt('Sign in to another server')"
          :placeholder="tt('Another server, then Enter')"
          class="h-7 w-full border border-accented bg-surface px-2 text-[12px] text-strong outline-none placeholder:text-dimmed focus:border-accent"
        >
      </form>
      <p
        v-if="switching.error"
        role="alert"
        class="m-0 px-[9px] py-1 text-[11.5px] text-bad"
      >
        {{ switching.error }}
      </p>
    </template>
  </UiMenu>
</template>
