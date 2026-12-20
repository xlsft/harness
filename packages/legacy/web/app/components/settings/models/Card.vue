<script setup lang="ts">
import { useTemplateRef, watch } from 'vue'
import type Enabled from './Enabled.vue'
import type Balance from './Balance.vue'
import type Discovery from './Discovery.vue'
import { useProviderCard } from '~/composables/settings/useProviderCard'
import type { PresetView, ProtocolView, ProviderView } from '~/lib/providers/types'

const props = defineProps<{
  provider: ProviderView
  preset?: PresetView
  protocols: ProtocolView[]
  canManageGlobal: boolean
  // Open the model list right away (just connected).
  autoOpen?: boolean
}>()
const emit = defineEmits<{ close: [], changed: [], error: [message: string] }>()

const balance = useTemplateRef<InstanceType<typeof Balance>>('balance')
const discovery = useTemplateRef<InstanceType<typeof Discovery>>('discovery')
const connection = useConnectionStore()
const { provider: p, actions, busy, mutate, editing, save, commit } = useProviderCard(props, emit, () => discovery.value?.refresh())
const classifier = computed<boolean>(() => p.value.group === 'classifier')
const oauth = computed(() => p.value.presetId.startsWith('oauth-'))
const needsKey = computed<boolean>(() => !!props.preset?.fields.some(field =>
  field.name === 'api_key' && field.required && (!field.modes?.length || field.modes.includes(p.value.options?.credential_mode ?? ''))
))
const hasModels = computed(() => !classifier.value || p.value.type === 'decision-model')
const meta = computed(() => {
  const parts: string[] = []
  if (!props.preset) parts.push(props.protocols.find(x => x.id === p.value.type)?.label ?? p.value.type)
  if (!props.preset || props.preset.local) parts.push(p.value.baseUrl)
  if (oauth.value) parts.push('OAuth')
  else if (!p.value.credentials?.length) parts.push(p.value.keySet ? `key ${p.value.keyHint}` : 'no key')
  if (p.value.headerNames.length) parts.push(`${p.value.headerNames.length} header${p.value.headerNames.length > 1 ? 's' : ''}`)
  return parts.join(' · ')
})
const enabled = useTemplateRef<InstanceType<typeof Enabled>>('enabled')
const disconnecting = ref(false)
const keysOpen = ref(false)
const browsing = computed(() => !!discovery.value?.open && !editing.value && !keysOpen.value)
const back = useTemplateRef<HTMLButtonElement>('back')
const add = useTemplateRef<HTMLButtonElement>('add')
watch(browsing, (active) => {
  if (active) back.value?.focus({ preventScroll: true })
  else if (!keysOpen.value && !editing.value) add.value?.focus({ preventScroll: true })
}, { flush: 'post' })

function escapeCatalog(event: KeyboardEvent) {
  if (!browsing.value || event.defaultPrevented || event.isComposing || menu.value || disconnecting.value) return
  event.preventDefault()
  event.stopPropagation()
  discovery.value?.toggle()
}
const menu = ref(false)
const protocol = computed(() => props.protocols.find(item => item.id === p.value.type)?.label ?? p.value.type)
const activeKeys = computed(() => p.value.credentials?.length ? p.value.credentials.filter(key => key.enabled).length : Number(p.value.keySet))
</script>

<template>
  <div
    class="flex flex-col"
    :aria-label="`${p.name} (${p.scope === 'global' ? 'everyone' : 'yours'})`"
    role="group"
    @keydown.esc="escapeCatalog"
  >
    <div class="sticky top-0 z-10 flex items-center gap-3 border-b border-line bg-default px-5 py-4">
      <button
        v-if="browsing"
        ref="back"
        type="button"
        class="flex shrink-0 items-center gap-1.5 rounded-control py-1.5 pr-3 pl-2 text-xs font-medium text-accent hover:bg-accent/15 focus-visible:ring-2 focus-visible:ring-accent"
        @click="discovery?.toggle()"
      >
        <UiIcon
          name="arrow-left"
          :size="16"
        />
        {{ tt('Back to models') }}
      </button>
      <UiMonogram
        v-else
        :text="preset?.icon"
        icon="box"
      />
      <div class="min-w-0 flex-1">
        <h2 class="truncate text-base font-semibold text-strong">
          {{ browsing ? tt('Add model') : p.name }}
        </h2>
        <p
          class="set-desc flex items-center gap-1.5"
          :title="meta"
        >
          <span
            v-if="browsing"
            class="truncate"
          >{{ p.name }}</span>
          <span
            v-else
            class="size-1.5 shrink-0 rounded-full"
            :class="!p.enabled ? 'bg-muted' : needsKey && !p.keySet ? 'bg-warn' : 'bg-ok'"
          />
          <span
            v-if="!browsing"
            class="truncate"
          >{{ !p.enabled ? tt('Disabled') : needsKey && !p.keySet ? tt('Key required') : tt('Connected') }}<template v-if="p.group !== 'image'"> · {{ protocol }}</template> · {{ p.scope === 'global' ? tt('Everyone') : tt('Only you') }}</span>
        </p>
      </div>
      <UiMenu
        v-if="p.editable && !editing"
        v-model:open="menu"
        :label="tt('Connection settings')"
      >
        <UiMenuItem
          v-if="p.group !== 'image'"
          :disabled="actions.testDisabled"
          @click="menu = false; actions.check()"
        >
          {{ actions.testing ? tt('Testing…') : tt('Test connection') }}
        </UiMenuItem>
        <UiMenuItem
          v-if="!preset && !oauth"
          :disabled="actions.testing"
          @click="menu = false; editing = true"
        >
          {{ tt('Edit') }}
        </UiMenuItem>
        <UiMenuItem
          v-if="balance?.available"
          :disabled="balance.pending"
          @click="menu = false; balance?.toggle()"
        >
          {{ balance.label }}
        </UiMenuItem>
        <UiMenuItem @click="menu = false; actions.toggle()">
          {{ p.enabled ? tt('Disable provider') : tt('Enable provider') }}
        </UiMenuItem>
        <UiMenuItem
          danger
          @click="menu = false; disconnecting = true"
        >
          {{ tt('Disconnect') }}
        </UiMenuItem>
      </UiMenu>
      <UiIconButton
        icon="close"
        :label="tt('Close')"
        @click="emit('close')"
      />
    </div>
    <SettingsProviderRemove
      v-if="p.editable"
      v-model:open="disconnecting"
      external
      :target="p.name"
      :action="tt('Disconnect')"
      :warning="p.scope === 'global' ? tt('This removes the connection and its keys for everyone.') : tt('This removes your connection and its keys.')"
      :remove="actions.disconnect"
    />
    <p
      v-if="actions.test"
      role="status"
      class="px-5 pt-3 text-xs"
      :class="actions.test.ok ? 'text-ok' : 'text-bad'"
    >
      {{ actions.test.message }}
    </p>
    <SettingsModelsCustom
      v-if="editing"
      :group="p.group"
      :protocols="protocols.filter(x => x.group === p.group)"
      :can-manage-global="canManageGlobal"
      :busy="busy.has('save')"
      :provider="p"
      @update="save"
      @cancel="editing = false"
    />

    <div v-if="!editing && keysOpen">
      <UiButton
        variant="ghost"
        size="md"
        class="mx-4 my-2"
        @click="keysOpen = false"
      >
        <UiIcon name="arrow-left" />{{ tt('Back to provider') }}
      </UiButton>
      <SettingsModelsCredentials
        :provider="p"
        :preset="preset"
        :commit="commit"
        :testing="actions.testing"
      />
    </div>
    <SettingsModelsBalance
      v-if="p.editable && p.group === 'llm'"
      :key="`${connection.version}:${p.id}`"
      ref="balance"
      :provider="p"
      :hidden="editing"
      @error="emit('error', $event)"
    />
    <section
      v-show="!editing && !keysOpen"
    >
      <slot v-if="p.group === 'image'" />
      <template v-else>
        <template v-if="!editing">
          <div
            v-if="hasModels && !enabled?.current && !browsing"
            class="flex items-center justify-between gap-3 px-5 pt-4 pb-3"
          >
            <div>
              <h3 class="text-[13px] font-semibold text-strong">
                {{ tt('Models') }}
              </h3>
              <p class="set-desc mt-1">
                {{ classifier ? tt('The default model reviews actions in Auto mode.') : p.billing === 'plan' ? tt('Select a model to set its default effort.') : tt('Prices are per million input and output tokens.') }}
              </p>
            </div>
            <button
              v-if="p.editable"
              ref="add"
              type="button"
              class="flex shrink-0 items-center gap-1.5 rounded-control px-3 py-1.5 text-xs font-medium text-accent hover:bg-accent/15 focus-visible:bg-accent/15 focus-visible:ring-2 focus-visible:ring-accent active:bg-accent/25"
              @click="discovery?.toggle()"
            >
              <UiIcon
                name="plus"
                :size="16"
              />{{ tt('Add model') }}
            </button>
          </div>
          <p
            v-if="hasModels && !p.models.length && !discovery?.open"
            class="px-5 pb-4 text-xs text-muted"
          >
            {{ classifier ? tt('Add a decision model to review actions.') : tt('Enable a model to start using this provider in chat.') }}
          </p>
        </template>
        <SettingsModelsEnabled
          v-if="hasModels && p.models.length"
          ref="enabled"
          :provider="p"
          :visible="!editing && !discovery?.open"
          :busy="busy"
          :mutate="mutate"
        />

        <SettingsModelsDiscovery
          v-if="hasModels"
          ref="discovery"
          :provider="p"
          :preset="preset"
          :auto-open="autoOpen"
          :hidden="editing"
          :busy="busy"
          :mutate="mutate"
          @changed="emit('changed')"
          @error="emit('error', $event)"
        />
        <template v-if="!editing">
          <SettingsProviderChoice
            v-if="classifier && !browsing"
            :provider="p"
          />
        </template>
      </template>
      <button
        v-if="!oauth && (p.editable || p.credentials?.length) && !enabled?.current"
        type="button"
        class="flex w-full items-center gap-2.5 border-t border-line px-5 py-4 text-[13px] font-medium text-strong hover:bg-hover"
        :aria-label="tt('API keys')"
        :disabled="actions.testing"
        @click="keysOpen = true"
      >
        <UiIcon
          name="lock"
          :size="16"
        />
        {{ tt('API keys') }}
        <span class="text-xs font-normal text-muted">{{ tt('{0} active', [activeKeys]) }}</span>
        <span class="ml-auto text-xs font-normal text-muted">{{ balance?.remaining }}</span>
        <UiIcon
          name="right"
          class="text-muted"
        />
      </button>
    </section>
  </div>
</template>
