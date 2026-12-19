<script setup lang="ts">
import type { SubscriptionProvider } from '~/gen/harness/agent/v1/localmodels_pb'
import { PLAN_LOGOS, PLAN_USAGE } from '~/lib/providers/subscriptions'
import { contextLabel } from '~/lib/providers/types'
import type { ModelInfo } from '~/lib/session/catalog'
import { useSessionStore } from '~/stores/session.store'
import { useSubscriptionStore } from '~/stores/subscription.store'
import { useSettingsAction } from '~/composables/settings/useSettingsAction'

const props = defineProps<{ plan?: SubscriptionProvider, variant?: 'connected' }>()
const emit = defineEmits<{ removed: [] }>()
const session = useSessionStore()
const subscription = useSubscriptionStore()
const { run, error } = useSettingsAction()
const state = ref<{ open?: boolean, pending?: boolean }>({})
const controller = new AbortController()

async function disconnect() {
  if (state.value.pending) return false
  state.value.pending = true
  const { signal } = controller
  const success = await run(async () => {
    if (props.plan) return subscription.remove(props.plan.id, signal)
    await subscription.disconnect(signal)
  })
  if (signal.aborted) return false
  state.value.pending = undefined
  if (success) {
    state.value.open = undefined
    emit('removed')
  }
  return success
}

const id = computed<string>(() => props.plan?.id ?? 'chatgpt')
const name = computed<string>(() => props.plan?.name ?? tt('ChatGPT'))
const usage = computed<string | undefined>(() => PLAN_USAGE[id.value])
const prefix = computed<string>(() => `local:${id.value}/`)
const models = computed<ModelInfo[]>(() => session.models.filter(model => model.id.startsWith(prefix.value)))

onScopeDispose(() => controller.abort())
</script>

<template>
  <SettingsProviderTile
    v-if="variant === 'connected'"
    :name="name"
    :logo="PLAN_LOGOS[id]"
    @click="state.open = true"
  >
    {{ tt('Only you') }} · {{ models.length === 1 ? tt('1 model') : tt('{0} models', [models.length]) }}
  </SettingsProviderTile>
  <SettingsProviderEntry
    v-else
    :name="name"
    :logo="PLAN_LOGOS[id]"
    aria-haspopup="dialog"
    @click="state.open = true"
  >
    <template #description>
      <template v-if="plan?.id === 'ollama-cloud'">
        {{ tt('Key saved. The first chat verifies access.') }}
      </template>
      <template v-else-if="plan">
        {{ tt('Connected · {0} models', [models.length]) }}
      </template>
      <template v-else>
        {{ tt('Connected · Only you on this device') }}
      </template>
    </template>
  </SettingsProviderEntry>
  <UiModal
    v-if="state.open"
    open
    appear
    :label="name"
    data-settings-controls
    class="max-h-full w-full max-w-xl overflow-hidden bg-default"
    @dismiss="state.open = undefined"
  >
    <header class="flex items-center gap-3 border-b border-line px-5 py-4">
      <UiMonogram
        :text="PLAN_LOGOS[id]"
        icon="box"
      />
      <div class="min-w-0 flex-1">
        <h2 class="truncate text-base font-semibold text-strong">
          {{ name }}
        </h2>
        <p class="set-desc flex items-center gap-1.5">
          <span class="size-1.5 shrink-0 rounded-full bg-ok" />
          {{ tt('Connected · Only you on this device') }}
        </p>
      </div>
      <UiIconButton
        icon="close"
        :label="tt('Close')"
        @click="state.open = undefined"
      />
    </header>
    <section class="min-h-0 overflow-y-auto p-5">
      <h3 class="mb-3 text-sm font-semibold text-strong">
        {{ tt('Models') }}
      </h3>
      <ul class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <li
          v-for="model in models"
          :key="model.id"
          class="set-tile flex min-w-0 flex-col gap-3 p-3.5"
        >
          <span class="wrap-anywhere text-sm font-medium text-strong">{{ model.displayName || model.displayId || model.id.slice(prefix.length) }}</span>
          <span
            v-if="model.contextWindow"
            class="set-desc"
          >{{ contextLabel(model.contextWindow) }}</span>
        </li>
      </ul>
      <p
        v-if="!models.length"
        class="set-desc"
      >
        {{ tt('{0} models', [0]) }}
      </p>
    </section>
    <footer class="flex flex-wrap items-center gap-3 border-t border-line px-5 py-3 text-sm">
      <SettingsProviderRemove
        :target="name"
        :action="tt('Disconnect')"
        :warning="error ? tt('Could not update {0}. Check your access and try again.', [name]) : tt('This removes your connection and its keys.')"
        :remove="disconnect"
      />
      <AppExternalLink
        v-if="usage"
        as="button"
        :href="usage"
        class="ml-auto inline-flex items-center gap-1.5 rounded-control px-2.5 py-1.5 text-xs font-medium text-accent hover:bg-accent/10 focus-visible:ring-2 focus-visible:ring-accent"
      >
        {{ tt('Manage usage') }}
        <UiIcon
          name="arrow-up-right"
          :size="12"
        />
      </AppExternalLink>
    </footer>
  </UiModal>
</template>
