<script setup lang="ts">
// One connected provider (Settings > Providers): status (key, last test), its models and the actions the
// caller may take. LLM providers list the models they offer (asked from the service, or the preset's curated
// list) with a switch each: on adds the model to the catalog, off removes it. Classifier providers show
// their decision models. Global providers are read-only for non-admins.
import type { ProviderLimitsView } from '~/lib/limits/types'
import type { ModelCandidateView, ModelPriceView, PresetView, PriceSourceName, ProtocolView, ProviderCredentialView, ProviderPatch, ProviderView, ProvidersApi, TestResult } from '~/lib/providers/types'
import { contextLabel } from '~/lib/providers/types'
import type { EffortName } from '~/lib/session/types'

const sessions = useSessionStore()
const { prefs, save: saveDefault, effortOf, setEffort } = useSessionDefaults()
// The model new sessions start with: the one chosen here, else the server's default.
const isDefault = (id: string) => ((!prefs.value.engine && prefs.value.model) || sessions.defaultModel || sessions.models[0]?.id) === id
function toggleDefault(id: string) {
  saveDefault('model', prefs.value.model === id ? '' : id)
}
const catalogOf = (id: string) => sessions.models.find(x => x.id === id)
// Effort levels from the model catalog (none until the model is in it).
const levelsOf = (id: string) => {
  const m = catalogOf(id)
  return m ? modelEfforts(m) : []
}

const props = defineProps<{
  provider: ProviderView
  preset?: PresetView
  protocols: ProtocolView[]
  canManageGlobal: boolean
  api: ProvidersApi
  // Open the model list right away (just connected).
  autoOpen?: boolean
}>()
const emit = defineEmits<{ changed: [], error: [message: string] }>()

const p = computed(() => props.provider)
const classifier = computed(() => p.value.group === 'classifier')
// Classifiers page: whether this provider is the default for everyone (admins set it) and whether the
// caller uses it for themselves (off follows the default); one at a time each.
const classifierState = inject(CLASSIFIER, null)
const defaultForAll = computed(() => classifierState?.my.value?.defaultProviderId === p.value.id)
const mine = computed(() => classifierState?.my.value?.mine.choice === 'provider' && classifierState.my.value.mine.providerId === p.value.id)
const decidesForMe = computed(() => classifierState?.effectiveProviderId.value === p.value.id)
function toggleMine() {
  void classifierState?.setMine(mine.value ? { choice: 'default' } : { choice: 'provider', providerId: p.value.id })
}
const busy = ref('')
const test = ref<TestResult | null>(null)

function message(e: unknown) {
  return e instanceof Error ? e.message.replace(/^\[\w+\]\s*/, '') : String(e)
}

async function run(what: string, fn: () => Promise<unknown>) {
  busy.value = what
  try {
    await fn()
    return true
  } catch (e) {
    emit('error', message(e))
    return false
  } finally {
    busy.value = ''
  }
}

async function runTest() {
  await run('test', async () => {
    test.value = await props.api.test(p.value.id)
  })
}

// --- Models ---------------------------------------------------------------------------------------

const open = ref(false)
const candidates = ref<ModelCandidateView[] | null>(null)
const filter = ref('')
const manual = ref('')

async function openModels() {
  open.value = !open.value
  if (open.value && !candidates.value) {
    const ok = await run('models', async () => {
      candidates.value = await props.api.discover(p.value.id)
    })
    // The service's list may have told more about the models already on (efforts, images).
    if (ok && p.value.models.length) emit('changed')
  }
}
onMounted(() => {
  if (props.autoOpen && p.value.editable && !classifier.value) void openModels()
})

const shown = computed(() => {
  const q = filter.value.toLowerCase()
  const list = candidates.value ?? []
  return list.filter(c => !q || c.upstream.toLowerCase().includes(q) || c.name.toLowerCase().includes(q)).slice(0, 80)
})

function enabledId(upstream: string) {
  return p.value.models.find(m => m.upstream === upstream)?.id
}

async function setModel(c: { upstream: string, name?: string, contextWindow?: number }, on: boolean) {
  const id = enabledId(c.upstream)
  const ok = await run(`m:${c.upstream}`, async () => {
    if (on && !id) await props.api.addModel(p.value.id, { upstream: c.upstream, name: c.name && c.name !== c.upstream ? c.name : undefined, contextWindow: c.contextWindow || undefined })
    else if (!on && id) await props.api.removeModel(id)
  })
  if (ok) emit('changed')
}

async function addManual() {
  const id = manual.value.trim()
  if (!id) return
  await setModel({ upstream: id }, true)
  manual.value = ''
}

// The levels a model takes, set by hand: many services do not say in their model lists. Kept from then on.
const editingLevels = ref('')
async function toggleLevel(m: { id: string, efforts: EffortName[] }, level: EffortName) {
  const next = ALL_EFFORTS.filter(e => e === level ? !m.efforts.includes(e) : m.efforts.includes(e))
  if (await run(`levels:${m.id}`, () => props.api.setModelEfforts(m.id, next))) emit('changed')
}
// The level recommended for new sessions, or none ('').
async function setRecommended(m: { id: string, efforts: EffortName[] }, level: EffortName | '') {
  if (await run(`levels:${m.id}`, () => props.api.setModelEfforts(m.id, [...m.efforts], level))) emit('changed')
}

// The price of a model, set by hand: kept from then on, also when emptied (no price).
const editingPrice = ref('')
const priceDraft = reactive({ input: '', output: '', cacheRead: '', cacheWrite: '' })
function togglePrice(m: { id: string, pricing?: ModelPriceView }) {
  editingPrice.value = editingPrice.value === m.id ? '' : m.id
  const text = (n: number | undefined) => n === undefined ? '' : String(n)
  Object.assign(priceDraft, { input: text(m.pricing?.input), output: text(m.pricing?.output), cacheRead: text(m.pricing?.cacheRead), cacheWrite: text(m.pricing?.cacheWrite) })
}
const priceEmpty = computed(() => Object.values(priceDraft).every(v => !v.trim()))
// Input and output go together; the cache prices are optional (they follow input).
const priceValid = computed(() => priceEmpty.value || (!!priceDraft.input.trim() && !!priceDraft.output.trim()))
async function savePrice(m: { id: string }) {
  const n = (v: string) => v.trim() ? Number(v) : undefined
  const pricing = priceEmpty.value ? null : { input: Number(priceDraft.input), output: Number(priceDraft.output), cacheRead: n(priceDraft.cacheRead), cacheWrite: n(priceDraft.cacheWrite) }
  if (await run(`price:${m.id}`, () => props.api.setModelPricing(m.id, pricing))) {
    editingPrice.value = ''
    emit('changed')
  }
}
const priceLabel = (m: { pricing?: ModelPriceView }) => m.pricing ? `$${m.pricing.input} / $${m.pricing.output}` : 'price'
const PRICE_SOURCE: Record<PriceSourceName, string> = { hand: 'set by hand', list: 'from the provider\'s list', catalog: 'from the catalog', preset: 'from the preset' }
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
// Where a price came from and since when; empty for one from before sources were recorded.
function priceOrigin(m: { pricing?: ModelPriceView, pricingSource?: PriceSourceName, pricingUpdatedAt?: string }) {
  if (!m.pricingSource) return ''
  return m.pricingUpdatedAt ? `${PRICE_SOURCE[m.pricingSource]}, ${day(m.pricingUpdatedAt)}` : PRICE_SOURCE[m.pricingSource]
}
async function acceptPrice(m: { id: string }) {
  if (await run(`price:${m.id}`, () => props.api.acceptModelPriceChange(m.id))) {
    // An open form holds the old numbers.
    if (editingPrice.value === m.id) editingPrice.value = ''
    emit('changed')
  }
}

// --- Balance ---------------------------------------------------------------------------------------

// A provider that cannot report its balance takes an entered amount, which the server turns into an estimate. Whether it
// may is the server's call (balanceEntry).
const limits = ref<ProviderLimitsView | null>(null)
async function loadLimits() {
  if (p.value.group !== 'llm' || !p.value.editable || !sessions.transport) return
  try {
    limits.value = (await sessions.transport.limits().getProviderLimits({ providerIds: [p.value.id] })).providers[0] ?? null
  } catch { /* no server: no entry */ }
}
onMounted(loadLimits)
const estimate = computed(() => limits.value?.balance?.estimated ? limits.value.balance : undefined)
const editingBalance = ref(false)
const balanceAmount = ref('')
const balanceDate = ref('')
const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
function toggleBalance() {
  editingBalance.value = !editingBalance.value
  balanceAmount.value = estimate.value?.balance !== undefined ? String(Math.max(0, estimate.value.balance)) : ''
  balanceDate.value = ''
}
async function saveBalance(amount: number | undefined) {
  // The start of the chosen day here; no date: right now.
  const asOf = amount !== undefined && balanceDate.value ? new Date(`${balanceDate.value}T00:00:00`).toISOString() : undefined
  const ok = await run('balance', async () => {
    limits.value = await sessions.transport!.limits().setBalanceEstimate(p.value.id, amount, asOf)
  })
  if (ok) editingBalance.value = false
}

// Decision models of a classifier provider (the preset's list; a custom one is set in the classifier).
const decisionModels = computed(() => props.preset?.defaultModels ?? [])

// --- Edit / key / disconnect -----------------------------------------------------------------------

const editing = ref(false)
const replacingKey = ref(false)
const newKey = ref('')
const addingKey = ref(false)
const editingCredential = ref('')
const keyLabel = ref('')

async function addCredential() {
  if (await run('credential', () => props.api.addCredential(p.value.id, newKey.value.trim(), keyLabel.value.trim()))) {
    addingKey.value = false
    newKey.value = ''
    keyLabel.value = ''
    emit('changed')
  }
}
async function replaceCredential() {
  if (await run('credential', () => props.api.updateCredential(p.value.id, editingCredential.value, { apiKey: newKey.value.trim() }))) {
    editingCredential.value = ''
    newKey.value = ''
    emit('changed')
  }
}
async function toggleCredential(c: ProviderCredentialView) {
  if (await run(`credential:${c.id}`, () => props.api.updateCredential(p.value.id, c.id, { enabled: !c.enabled }))) emit('changed')
}
async function deleteCredential(c: ProviderCredentialView) {
  if (await run(`credential:${c.id}`, () => props.api.deleteCredential(p.value.id, c.id))) emit('changed')
}

async function save(patch: ProviderPatch) {
  if (await run('save', () => props.api.update(p.value.id, patch))) {
    editing.value = false
    replacingKey.value = false
    newKey.value = ''
    test.value = null
    candidates.value = null
    emit('changed')
    if (open.value && !classifier.value) {
      await run('models', async () => {
        candidates.value = await props.api.discover(p.value.id)
      })
    }
  }
}

async function toggleEnabled() {
  if (await run('toggle', () => props.api.update(p.value.id, { enabled: !p.value.enabled }))) emit('changed')
}

const confirming = ref(false)
async function disconnect() {
  if (!confirming.value) {
    confirming.value = true
    setTimeout(() => (confirming.value = false), 4000)
    return
  }
  confirming.value = false
  if (await run('remove', () => props.api.remove(p.value.id))) emit('changed')
}

const meta = computed(() => {
  const parts: string[] = []
  if (!props.preset) parts.push(props.protocols.find(x => x.id === p.value.type)?.label ?? p.value.type)
  if (!props.preset || props.preset.local) parts.push(p.value.baseUrl)
  parts.push(p.value.keySet ? `key ${p.value.keyHint}` : 'no key')
  if (p.value.headerNames.length) parts.push(`${p.value.headerNames.length} header${p.value.headerNames.length > 1 ? 's' : ''}`)
  return parts.join(' · ')
})

const input = 'h-7 w-full border border-accented bg-default px-2 text-[12px] text-strong outline-none focus:border-accent'
const PRICE_FIELDS = [
  { key: 'input', label: tt('Input'), placeholder: '' },
  { key: 'output', label: tt('Output'), placeholder: '' },
  { key: 'cacheRead', label: tt('Cache read'), placeholder: 'as input' },
  { key: 'cacheWrite', label: tt('Cache write'), placeholder: 'as input' }
] as const
</script>

<template>
  <div
    class="flex flex-col border-t border-default"
    :aria-label="`${p.name} (${p.scope === 'global' ? 'everyone' : 'yours'})`"
    role="group"
  >
    <SettingsCustomForm
      v-if="editing"
      :group="p.group"
      :protocols="protocols.filter(x => x.group === p.group)"
      :can-manage-global="canManageGlobal"
      :busy="busy === 'save'"
      :provider="p"
      @update="save"
      @cancel="editing = false"
    />

    <template v-else>
      <div class="flex flex-wrap items-center gap-x-3 gap-y-2 py-2 pr-3 pl-[52px] text-[12px] max-sm:pl-3">
        <span class="flex min-w-[200px] flex-1 flex-col gap-0.5">
          <span class="flex items-center gap-2 text-strong">
            <span
              class="size-1.5 shrink-0"
              :class="!p.enabled ? 'bg-graphite-400' : test ? (test.ok ? 'bg-ok' : 'bg-bad') : p.keySet || !preset?.fields.some(f => f.required && f.name === 'api_key' && (!f.modes?.length || f.modes.includes(p.options?.credential_mode ?? ''))) ? 'bg-ok' : 'bg-warn'"
            />
            <span class="truncate">{{ preset ? (p.scope === 'global' ? tt('Everyone') : tt('Only you')) : p.name }}</span>
            <span
              v-if="!preset"
              class="border border-default px-1 text-[10.5px] text-muted"
            >{{ p.scope === 'global' ? tt('Everyone') : tt('Only you') }}</span>
            <span
              v-if="!p.enabled"
              class="border border-default px-1 text-[10.5px] text-dimmed"
            >{{ tt('off') }}</span>
          </span>
          <span class="truncate text-[11.5px] text-muted">{{ meta }}</span>
          <span
            v-if="test"
            role="status"
            class="text-[11.5px]"
            :class="test.ok ? 'text-ok' : 'text-bad'"
          >{{ test.message }}</span>
        </span>
        <div
          v-if="p.editable"
          class="flex flex-wrap gap-1.5"
        >
          <UiButton
            size="sm"
            :disabled="busy === 'test'"
            @click="runTest"
          >
            {{ busy === 'test' ? tt('Testing…') : tt('Test') }}
          </UiButton>
          <UiButton
            v-if="!classifier"
            size="sm"
            :aria-expanded="open"
            @click="openModels"
          >
            {{ tt('Models{0}', [p.models.length ? ` · ${p.models.length}` : '']) }}
          </UiButton>
          <UiButton
            v-if="limits?.balanceEntry"
            size="sm"
            :aria-expanded="editingBalance"
            @click="toggleBalance"
          >
            {{ estimate ? tt('Balance ~${0}', [estimate.balance!.toFixed(2)]) : tt('Balance') }}
          </UiButton>
          <UiButton
            v-if="!preset?.cloud"
            size="sm"
            @click="addingKey = !addingKey"
          >
            {{ tt('Add key') }}
          </UiButton>
          <UiButton
            v-if="preset"
            size="sm"
            @click="replacingKey = !replacingKey"
          >
            {{ p.keySet ? tt('Replace key') : tt('Set key') }}
          </UiButton>
          <UiButton
            v-else
            size="sm"
            @click="editing = true"
          >
            {{ tt('Edit') }}
          </UiButton>
          <UiButton
            size="sm"
            @click="toggleEnabled"
          >
            {{ p.enabled ? tt('Disable') : tt('Enable') }}
          </UiButton>
          <UiButton
            size="sm"
            tone="danger"
            @click="disconnect"
          >
            {{ confirming ? tt('Confirm') : tt('Disconnect') }}
          </UiButton>
        </div>
        <span
          v-else
          class="text-[11.5px] text-dimmed"
        >{{ tt('managed by admins') }}</span>
      </div>

      <div
        v-if="p.credentials?.length"
        class="flex flex-col gap-1 pr-3 pb-2.5 pl-[52px] max-sm:pl-3"
      >
        <div
          v-for="c in p.credentials"
          :key="c.id"
          class="flex flex-wrap items-center gap-2 text-[11.5px]"
        >
          <span class="text-strong">{{ c.label || tt('API key') }}</span>
          <span class="font-mono text-muted">{{ c.hint }}</span>
          <span :class="c.status === 'active' ? 'text-ok' : 'text-muted'">{{ tt(c.status) }}</span>
          <template v-if="p.editable">
            <UiButton
              size="sm"
              @click="editingCredential = c.id; newKey = ''"
            >
              {{ tt('Replace') }}
            </UiButton>
            <UiButton
              size="sm"
              @click="toggleCredential(c)"
            >
              {{ c.enabled ? tt('Disable') : tt('Enable') }}
            </UiButton>
            <UiButton
              size="sm"
              tone="danger"
              @click="deleteCredential(c)"
            >
              {{ tt('Delete') }}
            </UiButton>
          </template>
        </div>
      </div>

      <form
        v-if="addingKey"
        class="flex flex-wrap gap-2 pr-3 pb-2.5 pl-[52px] max-sm:pl-3"
        @submit.prevent="addCredential"
      >
        <input
          v-model="keyLabel"
          :aria-label="tt('Key label')"
          :placeholder="tt('Label (optional)')"
          :class="input"
        >
        <input
          v-model="newKey"
          type="password"
          autocomplete="off"
          :aria-label="tt('Additional API key')"
          :placeholder="tt('New API key')"
          :class="input"
        >
        <UiButton
          size="sm"
          type="submit"
          variant="primary"
          :disabled="!newKey.trim() || busy === 'credential'"
        >
          {{ tt('Add key') }}
        </UiButton>
      </form>

      <form
        v-if="editingCredential"
        class="flex gap-2 pr-3 pb-2.5 pl-[52px] max-sm:pl-3"
        @submit.prevent="replaceCredential"
      >
        <input
          v-model="newKey"
          type="password"
          autocomplete="off"
          :aria-label="tt('Replacement API key')"
          :placeholder="tt('New API key')"
          :class="input"
        >
        <UiButton
          size="sm"
          type="submit"
          variant="primary"
          :disabled="!newKey.trim() || busy === 'credential'"
        >
          {{ tt('Save') }}
        </UiButton>
      </form>

      <form
        v-if="replacingKey"
        class="flex gap-2 pr-3 pb-2.5 pl-[52px] max-sm:pl-3"
        @submit.prevent="save({ apiKey: newKey.trim() })"
      >
        <input
          v-model="newKey"
          type="password"
          autocomplete="off"
          :aria-label="tt('New API key for {0}', [p.name])"
          :placeholder="tt('New API key')"
          :class="input"
        >
        <UiButton
          size="sm"
          type="submit"
          variant="primary"
          :disabled="!newKey.trim() || busy === 'save'"
        >
          {{ tt('Save') }}
        </UiButton>
      </form>

      <form
        v-if="editingBalance"
        class="flex flex-wrap items-center gap-2 pr-3 pb-2.5 pl-[52px] text-[11.5px] text-muted max-sm:pl-3"
        @submit.prevent="saveBalance(Number(balanceAmount))"
      >
        <input
          v-model="balanceAmount"
          inputmode="decimal"
          :aria-label="tt('Balance of {0} in USD', [p.name])"
          :placeholder="tt('Balance, USD')"
          :class="input"
          class="max-w-[120px]"
        >
        <input
          v-model="balanceDate"
          type="date"
          :max="today()"
          :aria-label="tt('Date of that balance; empty means now')"
          :title="tt('The balance at the start of this day; empty means right now')"
          :class="input"
          class="max-w-[140px]"
        >
        <UiButton
          size="sm"
          type="submit"
          variant="primary"
          :disabled="!balanceAmount.trim() || busy === 'balance'"
        >
          {{ tt('Save') }}
        </UiButton>
        <UiButton
          v-if="estimate"
          size="sm"
          :disabled="busy === 'balance'"
          @click="saveBalance(undefined)"
        >
          {{ tt('Clear') }}
        </UiButton>
        <span class="min-w-[200px] flex-1">{{ tt('An estimate: this amount minus what requests through harness cost from then on. Spending elsewhere isn\'t seen; after a top-up, enter it again.') }}</span>
      </form>

      <!-- Classifier: the default for everyone (admins; one at a time, none means rules, then the model)
           and the caller's own choice (off follows the default). -->
      <div
        v-if="classifier && classifierState?.my.value && p.scope === 'global'"
        class="flex flex-wrap items-center gap-x-4 gap-y-1.5 pr-3 pb-2 pl-[52px] text-[11.5px] max-sm:pl-3"
      >
        <button
          v-if="classifierState.settings.value"
          type="button"
          role="switch"
          :aria-checked="defaultForAll"
          :aria-label="tt('Use {0} by default for everyone', [p.name])"
          class="flex items-center gap-1.5"
          :class="defaultForAll ? 'text-strong' : 'text-muted hover:text-strong'"
          @click="classifierState.setDefault(defaultForAll ? '' : p.id)"
        >
          <span
            class="flex size-3.5 items-center justify-center border"
            :class="defaultForAll ? 'border-accent bg-accent' : 'border-accented'"
          ><UiIcon
            v-if="defaultForAll"
            name="check"
            :size="10"
            class="text-strong"
          /></span>
          {{ tt('default for everyone') }}
        </button>
        <span
          v-else-if="defaultForAll"
          class="text-muted"
        >{{ tt('default for everyone') }}</span>
        <button
          v-if="p.enabled"
          type="button"
          role="switch"
          :aria-checked="mine"
          :aria-label="tt('Use {0} for me', [p.name])"
          class="flex items-center gap-1.5"
          :class="mine ? 'text-strong' : 'text-muted hover:text-strong'"
          @click="toggleMine"
        >
          <span
            class="flex size-3.5 items-center justify-center border"
            :class="mine ? 'border-accent bg-accent' : 'border-accented'"
          ><UiIcon
            v-if="mine"
            name="check"
            :size="10"
            class="text-strong"
          /></span>
          {{ tt('use for me') }}
        </button>
        <span
          v-if="decidesForMe"
          class="text-ok"
        >{{ tt('deciding for you') }}</span>
      </div>

      <!-- Classifier: its decision models -->
      <div
        v-if="classifier && decisionModels.length"
        class="flex flex-wrap items-center gap-1.5 pr-3 pb-2.5 pl-[52px] text-[11.5px] text-muted max-sm:pl-3"
      >
        {{ tt('Decision model{0}:', [decisionModels.length > 1 ? 's' : '']) }}
        <span
          v-for="m in decisionModels"
          :key="m.upstream"
          class="border border-default px-1.5 font-mono text-[11px] text-toned"
        >{{ m.upstream }}</span>
      </div>

      <!-- LLM: enabled models, and the offered ones when open -->
      <div
        v-if="!classifier && (p.models.length || open)"
        class="flex flex-col pr-3 pb-2.5 pl-[52px] max-sm:pl-3"
      >
        <!-- Enabled models with their default effort for new sessions (levels the model offers). -->
        <div
          v-if="!open"
          class="flex flex-col overflow-hidden border border-default"
        >
          <template
            v-for="m in p.models"
            :key="m.id"
          >
            <div class="flex min-h-8 items-center gap-3 border-b border-default px-2.5 text-[12px] last:border-b-0">
              <span
                class="min-w-0 flex-1 truncate text-strong"
                :title="m.id"
              >{{ m.name }}</span>
              <!-- One model is the default for new sessions (this browser); none set means the server's. -->
              <button
                type="button"
                role="switch"
                :aria-checked="isDefault(m.id)"
                :aria-label="tt('Use {0} by default', [m.name])"
                class="flex shrink-0 items-center gap-1.5 text-[11px]"
                :class="isDefault(m.id) ? 'text-strong' : 'text-muted hover:text-strong'"
                @click="toggleDefault(m.id)"
              >
                <span
                  class="flex size-3.5 items-center justify-center border"
                  :class="isDefault(m.id) ? 'border-accent bg-accent' : 'border-accented'"
                ><UiIcon
                  v-if="isDefault(m.id)"
                  name="check"
                  :size="10"
                  class="text-strong"
                /></span>
                {{ tt('default') }}
              </button>
              <div
                v-if="levelsOf(m.id).length"
                role="radiogroup"
                :aria-label="tt('Default effort for {0}', [m.name])"
                class="flex gap-[2px]"
              >
                <button
                  v-for="e in levelsOf(m.id)"
                  :key="e"
                  type="button"
                  role="radio"
                  :aria-checked="effortOf(catalogOf(m.id)!) === e"
                  class="border px-1.5 py-px text-[11px]"
                  :class="effortOf(catalogOf(m.id)!) === e ? 'border-line bg-raised text-strong' : 'border-transparent text-muted hover:text-strong'"
                  @click="setEffort(m.id, e)"
                >
                  {{ e }}
                </button>
              </div>
              <span
                v-else
                class="text-[11px] text-dimmed"
              >{{ tt('no effort levels') }}</span>
              <button
                v-if="p.editable && p.billing !== 'plan'"
                type="button"
                :aria-expanded="editingPrice === m.id"
                :aria-label="tt('Price of {0}', [m.name])"
                :title="['Per 1M tokens, input / output', priceOrigin(m)].filter(Boolean).join('; ')"
                class="shrink-0 text-[11px] tabular-nums"
                :class="editingPrice === m.id ? 'text-strong' : 'text-muted hover:text-strong'"
                @click="togglePrice(m)"
              >
                {{ priceLabel(m) }}
              </button>
              <button
                v-if="p.editable"
                type="button"
                :aria-expanded="editingLevels === m.id"
                :aria-label="tt('Effort levels {0} takes', [m.name])"
                class="shrink-0 text-[11px]"
                :class="editingLevels === m.id ? 'text-strong' : 'text-muted hover:text-strong'"
                @click="editingLevels = editingLevels === m.id ? '' : m.id"
              >
                {{ tt('levels') }}
              </button>
            </div>
            <form
              v-if="editingPrice === m.id"
              :aria-label="tt('Price of {0}', [m.name])"
              class="flex flex-wrap items-center gap-2 border-b border-default px-2.5 py-1.5 text-[11px] text-muted last:border-b-0"
              @submit.prevent="savePrice(m)"
            >
              <span>{{ tt('USD per 1M tokens') }}</span>
              <label
                v-for="f in PRICE_FIELDS"
                :key="f.key"
                class="flex items-center gap-1 whitespace-nowrap"
              >
                {{ f.label }}
                <input
                  v-model="priceDraft[f.key]"
                  inputmode="decimal"
                  :placeholder="f.placeholder"
                  :class="input"
                  class="max-w-[76px]"
                >
              </label>
              <UiButton
                size="sm"
                type="submit"
                variant="primary"
                :disabled="!priceValid || busy === `price:${m.id}`"
              >
                {{ tt('Save') }}
              </UiButton>
              <span v-if="priceOrigin(m)">{{ priceOrigin(m) }}</span>
            </form>
            <div
              v-if="p.editable && m.priceChangeHeld"
              role="group"
              :aria-label="tt('Price change held for {0}', [m.name])"
              class="flex flex-wrap items-center gap-2 border-b border-default px-2.5 py-1.5 text-[11px] text-muted last:border-b-0"
            >
              <span class="flex-1">
                {{ tt('Price change held, too large to apply by itself: {0} {1}, {2}. Still billed at {3}.', [PRICE_SOURCE[m.priceChangeHeld.source], priceLabel({ pricing: m.priceChangeHeld.proposed }), day(m.priceChangeHeld.heldAt), priceLabel(m)]) }}
              </span>
              <UiButton
                size="sm"
                :disabled="busy === `price:${m.id}`"
                @click="acceptPrice(m)"
              >
                {{ tt('Accept') }}
              </UiButton>
            </div>
            <div
              v-if="editingLevels === m.id"
              role="group"
              :aria-label="tt('Effort levels {0} takes', [m.name])"
              class="flex flex-wrap items-center gap-[2px] border-b border-default px-2.5 py-1 text-[11px] last:border-b-0"
            >
              <span class="mr-1.5 text-muted">{{ tt('Takes') }}</span>
              <button
                v-for="e in ALL_EFFORTS"
                :key="e"
                type="button"
                role="switch"
                :aria-checked="m.efforts.includes(e)"
                :disabled="busy === `levels:${m.id}`"
                class="border px-1.5 py-px"
                :class="m.efforts.includes(e) ? 'border-line bg-raised text-strong' : 'border-transparent text-muted hover:text-strong'"
                @click="toggleLevel(m, e)"
              >
                {{ e }}
              </button>
            </div>
            <div
              v-if="editingLevels === m.id && m.efforts.length"
              role="radiogroup"
              :aria-label="tt('Effort recommended for {0}', [m.name])"
              class="flex flex-wrap items-center gap-[2px] border-b border-default px-2.5 py-1 text-[11px] last:border-b-0"
            >
              <span class="mr-1.5 text-muted">{{ tt('Recommended') }}</span>
              <button
                v-for="e in m.efforts"
                :key="e"
                type="button"
                role="radio"
                :aria-checked="m.defaultEffort === e"
                :disabled="busy === `levels:${m.id}`"
                class="border px-1.5 py-px"
                :class="m.defaultEffort === e ? 'border-line bg-raised text-strong' : 'border-transparent text-muted hover:text-strong'"
                @click="setRecommended(m, e)"
              >
                {{ e }}
              </button>
              <button
                type="button"
                role="radio"
                :aria-checked="!m.defaultEffort"
                :disabled="busy === `levels:${m.id}`"
                class="border px-1.5 py-px"
                :class="!m.defaultEffort ? 'border-line bg-raised text-strong' : 'border-transparent text-muted hover:text-strong'"
                @click="setRecommended(m, '')"
              >
                {{ tt('none') }}
              </button>
            </div>
          </template>
        </div>

        <div
          v-else
          class="flex flex-col gap-1.5 border border-default p-2"
        >
          <div class="flex items-center gap-2 text-[11.5px] text-muted">
            <span v-if="busy === 'models'">{{ tt('Asking the service for its models…') }}</span>
            <span v-else-if="candidates">{{ tt('{0} {1} · {2} on', [candidates.length, preset && !preset.discoversModels ? 'models in the preset' : 'models offered', p.models.length]) }}</span>
            <span class="flex-1" />
            <input
              v-if="(candidates?.length ?? 0) > 10"
              v-model="filter"
              :aria-label="tt('Filter models')"
              :placeholder="tt('Filter')"
              :class="input"
              class="max-w-[200px]"
            >
          </div>
          <div class="max-h-[260px] overflow-y-auto">
            <label
              v-for="c in shown"
              :key="c.upstream"
              class="flex cursor-pointer items-center gap-2 py-[3px] text-[11.5px] hover:bg-hover"
            >
              <UiToggle
                :model-value="!!enabledId(c.upstream)"
                :label="tt('Use {0}', [c.upstream])"
                @update:model-value="setModel(c, $event)"
              />
              <span class="truncate text-toned">{{ c.name && c.name !== c.upstream ? c.name : c.upstream }}</span>
              <span
                v-if="c.name && c.name !== c.upstream"
                class="truncate font-mono text-[11px] text-dimmed"
              >{{ c.upstream }}</span>
              <span class="flex-1" />
              <span class="text-dimmed">{{ contextLabel(c.contextWindow) }}</span>
            </label>
            <!-- Enabled models the list does not offer (added by id). -->
            <label
              v-for="m in p.models.filter(m => !(candidates ?? []).some(c => c.upstream === m.upstream))"
              :key="m.id"
              class="flex items-center gap-2 py-[3px] text-[11.5px]"
            >
              <UiToggle
                :model-value="true"
                :label="tt('Use {0}', [m.upstream])"
                @update:model-value="setModel(m, $event)"
              />
              <span class="truncate text-toned">{{ m.name }}</span>
              <span class="truncate font-mono text-[11px] text-dimmed">{{ m.upstream }}</span>
            </label>
          </div>
          <form
            class="flex gap-2"
            @submit.prevent="addManual"
          >
            <input
              v-model="manual"
              :aria-label="tt('Model id for {0}', [p.name])"
              :placeholder="tt('Another model by its id')"
              :class="input"
            >
            <UiButton
              size="sm"
              type="submit"
              :disabled="!manual.trim()"
            >
              {{ tt('Add') }}
            </UiButton>
          </form>
        </div>
      </div>
    </template>
  </div>
</template>
