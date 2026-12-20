<script setup lang="ts">
import type { DesktopUpgrade } from '~~/modules/platform/desktop'
import DesktopUpgradeRequired from './UpgradeRequired.vue'
import { useDesktopSignIn } from '~/composables/account/useDesktopSignIn'

const props = defineProps<{ error?: string, incompatible?: DesktopUpgrade }>()
const emit = defineEmits<{ signedIn: [] }>()

const LINKS = [
  { label: 'harness.xlsft.com', url: 'https://harness.xlsft.com' },
  { label: 'GitHub', url: 'https://github.com/xlsft/harness' },
  { label: tt('Self-host the server'), url: 'https://github.com/xlsft/harness/tree/main/deploy' }
]

const { server, checking, managed, state, start, cancel, upgrade, disconnected } = useDesktopSignIn(() => props.error, () => emit('signedIn'), props.incompatible)
</script>

<template>
  <DesktopUpgradeRequired
    v-if="upgrade"
    :upgrade="upgrade"
    @disconnected="disconnected"
  />
  <div
    v-else
    class="flex h-svh flex-col bg-default px-5"
  >
    <div class="flex flex-1 items-center justify-center">
      <div class="flex w-full max-w-[420px] flex-col gap-6">
        <div class="flex flex-col gap-4">
          <UiWordmark class="h-[22px] w-auto self-start text-strong" />
          <div class="flex flex-col gap-1.5">
            <h1 class="m-0 text-[17px] font-semibold text-strong">
              {{ tt('Your workflow, unbounded.') }}
            </h1>
            <p class="m-0 text-[13px] leading-[1.6] text-toned">
              {{ tt('The coding agent you already know, with any model and a server you own.') }}
            </p>
          </div>
        </div>

        <form
          v-if="!state.code"
          class="flex flex-col gap-3"
          @submit.prevent="start"
        >
          <label class="flex flex-col gap-1.5 text-[12px] text-muted">
            {{ tt('Server') }}
            <input
              v-model="server"
              type="url"
              spellcheck="false"
              autocomplete="url"
              :disabled="checking"
              :readonly="managed"
              :aria-label="tt('Server URL')"
              placeholder="https://harness.example.com"
              class="h-9 rounded-control border border-accented bg-surface px-2.5 text-[12.5px] text-strong outline-none placeholder:text-dimmed focus:border-accent read-only:text-toned"
            >
            <span
              v-if="managed"
              class="text-[11.5px] text-muted"
            >{{ tt('Set by your administrator') }}</span>
          </label>
          <button
            type="submit"
            :disabled="checking || state.busy || !server.trim()"
            class="h-9 rounded-control bg-accent text-[12.5px] text-on-accent disabled:opacity-50"
          >
            {{ state.busy ? tt('Connecting…') : tt('Sign in') }}
          </button>
        </form>

        <div
          v-else
          class="flex flex-col gap-3 rounded-box border border-accented bg-surface p-4"
        >
          <span class="text-[12px] text-muted">{{ tt('Confirm this code in your browser') }}</span>
          <span class="text-center text-[24px] tracking-[0.2em] text-strong">{{ state.code.value }}</span>
          <span class="inline-flex items-center gap-2 text-[12px] text-muted">
            <UiIcon
              name="loading"
              :size="13"
              spin
              class="text-accent"
            />{{ tt('Waiting…') }}
          </span>
          <div class="flex gap-2">
            <AppExternalLink
              as="button"
              class="h-8 flex-1 rounded-control border border-default text-[12px] text-toned hover:text-strong"
              :href="state.code.uri"
            >
              {{ tt('Open the page again') }}
            </AppExternalLink>
            <button
              type="button"
              class="h-8 flex-1 rounded-control border border-default text-[12px] text-toned hover:text-strong"
              @click="cancel"
            >
              {{ tt('Cancel') }}
            </button>
          </div>
        </div>

        <p
          v-if="state.error"
          class="m-0 border border-bad px-2.5 py-1.5 text-[12px] text-bad select-text"
        >
          {{ state.error }}
        </p>
      </div>
    </div>

    <footer class="flex items-center justify-center gap-4 py-4 text-[11.5px] text-muted">
      <AppExternalLink
        v-for="l in LINKS"
        :key="l.url"
        as="button"
        class="inline-flex items-center gap-1 hover:text-strong"
        :href="l.url"
      >
        {{ l.label }}<UiIcon
          name="arrow-up-right"
          :size="11"
        />
      </AppExternalLink>
    </footer>
  </div>
</template>
