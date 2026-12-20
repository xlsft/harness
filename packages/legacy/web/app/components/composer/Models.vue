<script setup lang="ts">
import { usePinnedKeys } from '~/composables/settings/usePinnedKeys'
import { canPickModel, firstPickable, modelKey, modelSections, type ModelScope } from '~/lib/acp/modelChoices'
import type { ModelInfo } from '~/lib/session/catalog'
import { contextLabel } from '~/lib/providers/types'

const props = withDefaults(defineProps<{ selected: string, catalog?: ModelInfo[], selectedEngine?: string, scope?: ModelScope }>(), { selectedEngine: '', scope: () => ({ kind: 'new' }) })
const emit = defineEmits<{ pick: [id: string, engine: string] }>()

const store = useSessionStore()
const query = ref<string>('')
const input = ref<{ focus: () => void } | null>(null)
onMounted(() => {
  input.value?.focus()
  // What the agents offer now; a probe it starts shows when it finishes.
  if (props.scope.kind !== 'server') store.quietly(store.refreshAcpAgents({ cachedOnly: store.acpLoaded }))
})

const { keys: favorites, toggle: toggleFavorite } = usePinnedKeys('models')

const sections = computed(() => modelSections({
  models: props.catalog ?? store.models,
  agents: store.acpAgents,
  refusal: store.acpSwitchRefusal,
  scope: props.scope,
  query: query.value,
  favorites: favorites.value
}))
const selectedKey = computed(() => modelKey(props.selected, props.selectedEngine))

function pickFirst() {
  const m = firstPickable(sections.value)
  if (m) emit('pick', m.id, m.engine)
}
</script>

<template>
  <div>
    <div
      v-if="!selectedEngine && selected.startsWith('local:chatgpt/')"
      class="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs text-muted"
    >
      {{ tt('Using ChatGPT plan') }}
      <AppExternalLink href="https://chatgpt.com/settings/usage">
        {{ tt('Manage usage') }}
      </AppExternalLink>
    </div>
    <UiInput
      ref="input"
      v-model="query"
      variant="plain"
      class="w-full px-2.5 focus-within:ring-0!"
      icon="search"
      size="regular"
      :placeholder="tt('Search models')"
      :aria-label="tt('Search models')"
      @keydown.enter.prevent="pickFirst"
    />
    <div class="max-h-[min(340px,55dvh)] overflow-y-auto border-t border-line pt-1">
      <slot v-if="!query.trim()" />
      <p
        v-if="scope.kind === 'server' && scope.cloud && !query.trim()"
        class="px-3 py-2 text-xs text-muted"
      >
        {{ tt('These ACP agents can access local files and terminals. Choose a Harness model for this cloud instance.') }}
      </p>
      <template
        v-for="sec in sections"
        :key="sec.key"
      >
        <div class="px-3 pt-2.5 pb-1 text-[11px] text-muted first:pt-1.5">
          {{ sec.title }}
        </div>
        <div
          v-if="sec.note"
          class="flex items-baseline gap-2 px-3 pb-1 text-[11px]"
          :class="sec.failed ? 'text-warn' : 'text-muted'"
        >
          <span class="min-w-0 flex-1">{{ sec.note }}</span>
          <button
            v-if="sec.failed"
            type="button"
            class="shrink-0 text-toned hover:text-strong"
            @click="store.quietly(store.refreshAcpAgents({ refresh: true }))"
          >
            {{ tt('Try again') }}
          </button>
        </div>
        <div
          v-for="m in sec.rows"
          :key="m.key"
          class="group/model flex min-w-0 items-center rounded-control pr-1.5 focus-within:bg-raised hover:bg-raised"
        >
          <UiMenuItem
            role="menuitemradio"
            reserve
            :checked="m.key === selectedKey"
            :disabled="!canPickModel(m)"
            :title="m.disabledReason || undefined"
            :description="m.detail"
            :value="m.offline ? tt('offline') : m.contextWindow ? contextLabel(m.contextWindow) + (m.price ? ' · ' + m.price : '') : ''"
            :value-class="m.offline ? 'text-xs text-orange' : 'shrink-0 text-xs text-muted tabular-nums max-sm:hidden'"
            class="min-w-0 flex-1"
            @click="emit('pick', m.id, m.engine)"
          >
            <span class="min-w-0 wrap-anywhere">{{ m.name }}</span>
          </UiMenuItem>
          <button
            type="button"
            :aria-label="sec.favorites ? tt('Remove {0} from favorites', [m.name]) : tt('Add {0} to favorites', [m.name])"
            :aria-pressed="!!sec.favorites"
            class="flex size-6 shrink-0 items-center justify-center rounded-control transition-opacity duration-150 focus-visible:outline focus-visible:outline-accent"
            :class="sec.favorites ? 'text-warn' : 'text-muted opacity-0 group-hover/model:opacity-100 hover:text-strong focus-visible:opacity-100 pointer-coarse:opacity-100'"
            @click.stop="toggleFavorite(m.key)"
          >
            <UiIcon
              :name="sec.favorites ? 'star-filled' : 'star'"
              :size="14"
            />
          </button>
        </div>
      </template>
      <p
        v-if="!sections.length"
        class="m-0 px-3 py-5 text-center text-muted"
      >
        {{ tt('No models match.') }}
      </p>
    </div>
  </div>
</template>
