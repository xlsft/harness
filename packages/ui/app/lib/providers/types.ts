// ProvidersApi: what the settings screens need from harness.llm.v1.ProviderService (providers in three groups,
// LLM models, classifiers and web search; the presets to connect; their models; the default model per role; the
// auto-mode classifier; the search provider in use). The client
// forwards these calls to the server with the user's credentials, so the UI never holds server credentials.

import type { Pricing, Slots } from '~/gen/harness/llm/v1/gateway_pb'
import type {
  AddModelRequest,
  Classifier,
  ClassifierOverride as ClassifierOverrideMessage,
  CreateProviderRequest,
  Headers,
  ModelPriceCatalog,
  ProviderOptions,
  SearchSettings as SearchSettingsMessage,
  TestProviderResponse,
  UpdateProviderCredentialRequest,
  UpdateProviderRequest
} from '~/gen/harness/llm/v1/providers_pb'
import type { MessageFields } from '~~/modules/rpc/runtime/fields'
import type { EffortName } from '~/lib/session/types'

export type ProviderScopeName = 'global' | 'personal'
export type ProviderGroupName = 'llm' | 'classifier' | 'search'
// LLM providers: 'metered' (pay as you go: priced models count cost) or 'plan' (a subscription / coding plan:
// tokens only, never cost). Other groups: ''.
export type BillingName = 'metered' | 'plan' | ''

export interface ProviderModelView {
  id: string
  name: string
  upstream: string
  contextWindow: number
  // Effort levels the model takes, lowest first.
  efforts: EffortName[]
  // The level recommended for a new session, one of `efforts`.
  defaultEffort?: EffortName
  // USD per 1M tokens; absent: no price known.
  pricing?: ModelPriceView
  // Set by hand (also to none): model lists, the catalog and presets leave it alone.
  pricingSetByHand?: boolean
  // Where the price came from, and since when (RFC 3339); absent: not known.
  pricingSource?: PriceSourceName
  pricingUpdatedAt?: string
  // A change too large to apply by itself: `pricing` stays until someone accepts it or sets one.
  priceChangeHeld?: { proposed: ModelPriceView, source: PriceSourceName, heldAt: string }
}

export type PriceSourceName = 'hand' | 'list' | 'catalog' | 'preset'

/** Server price snapshot. The update time is empty until the first snapshot. */
export type PriceCatalogView = MessageFields<ModelPriceCatalog>

export interface PriceRefreshResult {
  ok: boolean
  message: string
  updated: number
  held: number
  catalog: PriceCatalogView
}

/**
 * Model rates in USD per million tokens. Cache rates may be absent in the editor.
 */
export type ModelPriceView = Pick<Pricing, 'input' | 'output'> & Partial<Pick<Pricing, 'cacheRead' | 'cacheWrite'>>

export interface ProviderCredentialView {
  id: string
  label: string
  hint: string
  enabled: boolean
  priority: number
  status: 'active' | 'standby' | 'disabled'
}

export interface ProviderView {
  id: string
  scope: ProviderScopeName
  group: ProviderGroupName
  // The preset it was connected from; '' for a custom provider.
  presetId: string
  type: string
  name: string
  baseUrl: string
  // Keys are write-only: only whether one is set, and its last characters.
  keySet: boolean
  keyHint: string
  credentials?: ProviderCredentialView[]
  headerNames: string[]
  enabled: boolean
  allowPrivateNetwork: boolean
  // The caller may change it (admins: global providers; everyone: their own).
  editable: boolean
  models: ProviderModelView[]
  // Search providers: their options by name (see PresetView.options); unset ones follow the default.
  options?: Record<string, string>
  // From its preset; custom providers are 'metered'.
  billing?: BillingName
}

export interface ProviderList {
  providers: ProviderView[]
  types: string[]
  canManageGlobal: boolean
  priceCatalog?: PriceCatalogView
}

export interface PresetFieldView {
  name: 'api_key' | 'base_url' | string
  label: string
  required: boolean
  placeholder: string
  // Cloud presets: only with these credential modes; absent or empty: always.
  modes?: string[]
  // Text of several lines (a service account file).
  multiline?: boolean
}

export interface PresetModelView {
  upstream: string
  name: string
  contextWindow: number
}

// A well-known service the user connects by entering only its fields.
export interface PresetView {
  id: string
  group: ProviderGroupName
  name: string
  description: string
  type: string
  baseUrl: string
  fields: PresetFieldView[]
  docsUrl: string
  keyUrl: string
  defaultModels: PresetModelView[]
  // Monogram drawn as the icon.
  icon: string
  discoversModels: boolean
  // Runs on the local network: only a global connection may reach it.
  local: boolean
  // Search presets: the settings a connected provider may change.
  options?: PresetOptionView[]
  // Ships with the server (the bundled SearXNG): nothing to connect; its provider id is the preset id.
  builtin?: boolean
  billing?: BillingName
  // A cloud platform with native credentials ("aws", "gcp", "azure"): `options` holds how to sign in.
  cloud?: string
}

/**
 * @param preset Preset offered by the server, absent for custom search.
 * @returns Whether adding the preset requires global provider management.
 */
export function requiresGlobalScope(preset?: PresetView): boolean {
  return preset?.group === 'classifier' || (preset?.group === 'llm' && preset.local)
}

export interface PresetOptionView {
  name: string
  label: string
  kind: 'number' | 'select' | 'text'
  // `globalOnly`: not for a personal provider (the server's own cloud identity).
  choices: { value: string, label: string, globalOnly?: boolean }[]
  defaultValue: string
  placeholder: string
  min: number
  max: number
  // Cloud presets: only with these credential modes; absent or empty: always.
  modes?: string[]
  required?: boolean
}

export interface ProtocolView {
  id: string
  group: ProviderGroupName
  label: string
  baseUrlHint: string
}

export interface PresetList {
  presets: PresetView[]
  protocols: ProtocolView[]
}

/** Presets supply their own defaults. Custom providers can specify the remaining fields. */
export type ProviderDraft = Partial<Pick<CreateProviderRequest,
  'presetId' | 'type' | 'baseUrl' | 'apiKey' | 'headers' | 'allowPrivateNetwork' | 'options'
>> & {
  scope: ProviderScopeName
  group?: ProviderGroupName
  name?: CreateProviderRequest['displayName']
}

/** Omitted fields stay unchanged. An empty key removes it and supplied maps replace existing values. */
export type ProviderPatch = Pick<UpdateProviderRequest, 'type' | 'baseUrl' | 'apiKey' | 'enabled' | 'allowPrivateNetwork'> & {
  name?: UpdateProviderRequest['displayName']
  headers?: Headers['values']
  options?: ProviderOptions['values']
}

/** Credential identifiers are separate arguments to the update operation. */
export type ProviderCredentialPatch = Omit<MessageFields<UpdateProviderCredentialRequest>, 'providerId' | 'credentialId'>

export interface ModelCandidateView {
  upstream: string
  name: string
  contextWindow: number
  // Ids of this provider's models that already use it.
  modelIds: string[]
}

/** The editor uses a numeric context window and permits a catalog alias for global providers. */
export type NewModel = Partial<Pick<AddModelRequest, 'id'>> & {
  upstream: AddModelRequest['upstreamModel']
  name?: AddModelRequest['displayName']
  contextWindow?: number
}

/** Connection test outcome and number of models found. */
export type TestResult = MessageFields<TestProviderResponse>

/** Server classifier settings with the uncertainty choices supported by the editor. */
export type ClassifierSettings = Omit<MessageFields<Classifier>, 'onUncertain'> & {
  onUncertain: 'next' | 'ask'
}

// A user's own classifier over the server default: 'default' follows it, 'none' runs no classifier (rules,
// then the model), 'provider' uses providerId. llmModel '' follows the server default's model.
export type ClassifierChoiceName = 'default' | 'none' | 'provider'

/** Personal classifier preference with the domain name for the selected policy. */
export type ClassifierOverride = Omit<MessageFields<ClassifierOverrideMessage>, 'choice'> & {
  choice: ClassifierChoiceName
}

export interface MyClassifier {
  mine: ClassifierOverride
  // The server default as configured: its classifier ('' none) and model ('' the classifier / small slot).
  defaultProviderId: string
  defaultLlmModel: string
}

/** Search defaults and the current personal override. */
export type SearchSettings = MessageFields<SearchSettingsMessage>

export const BUILTIN_SEARCH_ID = 'searxng'

/** Empty slots inherit defaults. The image default is managed separately by ImageService. */
export type ModelSlots = Omit<MessageFields<Slots>, 'image'>

export interface SlotSettings {
  slots: ModelSlots
  // The caller may change them (admins).
  editable: boolean
  // What each slot resolves to while empty ("Server default").
  defaults: ModelSlots
}

export const emptySlots = (): ModelSlots => ({ main: '', small: '', plan: '', title: '' })

// The models a slot may point at: global LLM models, grouped by provider.
export function slotModelOptions(providers: ProviderView[]): { value: string, label: string, hint?: string, group?: string }[] {
  return providers
    .filter(p => p.scope === 'global' && p.group === 'llm')
    .flatMap(p => p.models.map(m => ({ value: m.id, label: m.name, hint: contextLabel(m.contextWindow) || undefined, group: p.name })))
}

export interface ProvidersApi {
  presets(): Promise<PresetList>
  list(): Promise<ProviderList>
  create(draft: ProviderDraft): Promise<ProviderView>
  update(id: string, patch: ProviderPatch): Promise<ProviderView>
  addCredential(id: string, apiKey: string, label?: string): Promise<ProviderView>
  updateCredential(id: string, credentialId: string, patch: ProviderCredentialPatch): Promise<ProviderView>
  deleteCredential(id: string, credentialId: string): Promise<ProviderView>
  remove(id: string): Promise<void>
  discover(id: string): Promise<ModelCandidateView[]>
  test(id: string): Promise<TestResult>
  addModel(providerId: string, model: NewModel): Promise<void>
  // Sets by hand the levels a model takes, for lists that do not say. `defaultEffort`: the level to recommend, '' for
  // none; omitted: unchanged, unless `efforts` drops that level.
  setModelEfforts(modelId: string, efforts: EffortName[], defaultEffort?: EffortName | ''): Promise<void>
  // By hand and kept from then on; null: no price. Same access as setModelEfforts; refused on a plan provider.
  setModelPricing(modelId: string, pricing: ModelPriceView | null): Promise<void>
  // Takes the change held back on a model; the model goes on following that source. Same access as setModelPricing.
  acceptModelPriceChange(modelId: string): Promise<void>
  // Admin only: fetches the price catalog now and applies it.
  refreshModelPrices(): Promise<PriceRefreshResult>
  removeModel(modelId: string): Promise<void>
  getSlots(): Promise<SlotSettings>
  // Admin only: replaces main, small, plan and title.
  setSlots(s: ModelSlots): Promise<ModelSlots>
  // Admin only: the server default.
  getClassifier(): Promise<ClassifierSettings>
  setClassifier(c: ClassifierSettings): Promise<ClassifierSettings>
  // Anyone: the caller's own override and the server default it applies over.
  getMyClassifier(): Promise<MyClassifier>
  setMyClassifier(o: ClassifierOverride): Promise<MyClassifier>
  // Web search: anyone reads it and sets their own choice; the default is admin only.
  getSearch(): Promise<SearchSettings>
  setSearchDefault(providerId: string): Promise<SearchSettings>
  setMySearch(providerId: string): Promise<SearchSettings>
}

// Parses "Name: value" lines into headers; returns an error string for a malformed line.
export function parseHeaders(text: string): Record<string, string> | string {
  const out: Record<string, string> = {}
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (!line) continue
    const i = line.indexOf(':')
    const name = i > 0 ? line.slice(0, i).trim() : ''
    if (!/^[A-Za-z0-9-]+$/.test(name)) return `Not a header: ${line}`
    out[name] = line.slice(i + 1).trim()
  }
  return out
}

// "1M", "256k", or '' when unknown.
export function contextLabel(n: number): string {
  if (!n) return ''
  return n >= 1_000_000 ? `${Math.round(n / 100_000) / 10}M` : `${Math.round(n / 1000)}k`
}
