// ProvidersApi over harness.llm.v1.ProviderService, on the same connect transport (and agent token) as
// AgentService: the client forwards these calls to the server (packages/client/server/coreproxy.go).

import type { Transport } from '@connectrpc/connect'
import { getServiceClient } from '~~/modules/rpc/runtime/client'
import { Effort } from '~/gen/harness/llm/v1/content_pb'
import type { EffortName } from '~/lib/session/types'
import {
  ProviderScope,
  ProviderService,
  type Classifier,
  ClassifierChoice,
  type GetMyClassifierResponse,
  type Provider,
  type ProviderPreset,
  type SearchSettings as SearchSettingsMsg
} from '~/gen/harness/llm/v1/providers_pb'
import type { Slots } from '~/gen/harness/llm/v1/gateway_pb'
import type { BillingName, ClassifierOverride, ClassifierSettings, ModelPriceView, ModelSlots, MyClassifier, PresetView, PriceCatalogView, PriceSourceName, ProviderGroupName, ProviderView, ProvidersApi, SearchSettings } from './types'

const EFFORT_PB: Record<EffortName, Effort> = { low: Effort.LOW, medium: Effort.MEDIUM, high: Effort.HIGH, xhigh: Effort.XHIGH, max: Effort.MAX }
const EFFORT_NAME = Object.fromEntries(Object.entries(EFFORT_PB).map(([k, v]) => [v, k as EffortName])) as Partial<Record<Effort, EffortName>>
const group = (g: string): ProviderGroupName => g === 'classifier' || g === 'search' ? g : 'llm'
const billing = (b: string): BillingName => b === 'metered' || b === 'plan' ? b : ''

function priceView(p: { input: number, output: number, cacheRead: number, cacheWrite: number }): ModelPriceView {
  return { input: p.input, output: p.output, cacheRead: p.cacheRead || undefined, cacheWrite: p.cacheWrite || undefined }
}

function priceCatalogView(c: { enabled: boolean, updatedAt: string } | undefined): PriceCatalogView {
  return { enabled: c?.enabled ?? false, updatedAt: c?.updatedAt ?? '' }
}

export function providerView(p: Provider): ProviderView {
  return {
    id: p.id,
    scope: p.scope === ProviderScope.PERSONAL ? 'personal' : 'global',
    group: group(p.group),
    presetId: p.presetId,
    type: p.type,
    name: p.displayName || p.id,
    baseUrl: p.baseUrl,
    keySet: p.apiKeySet,
    keyHint: p.apiKeyHint,
    credentials: p.credentials.map(c => ({ id: c.id, label: c.label, hint: c.hint, enabled: c.enabled, priority: c.priority, status: c.status as 'active' | 'standby' | 'disabled' })),
    headerNames: [...p.headerNames],
    enabled: p.enabled,
    allowPrivateNetwork: p.allowPrivateNetwork,
    editable: p.editable,
    models: p.models.map(m => ({ id: m.id, name: m.displayName || m.id, upstream: m.upstreamModel, contextWindow: Number(m.contextWindow), efforts: m.efforts.map(e => EFFORT_NAME[e]).filter((e): e is EffortName => !!e), defaultEffort: EFFORT_NAME[m.defaultEffort], pricing: m.pricing ? priceView(m.pricing) : undefined, pricingSetByHand: m.pricingSetByHand || undefined, pricingSource: (m.pricingSource as PriceSourceName) || undefined, pricingUpdatedAt: m.pricingUpdatedAt || undefined, priceChangeHeld: m.priceChangeHeld?.proposed ? { proposed: priceView(m.priceChangeHeld.proposed), source: m.priceChangeHeld.source as PriceSourceName, heldAt: m.priceChangeHeld.heldAt } : undefined })),
    options: { ...p.options },
    billing: billing(p.billing)
  }
}

export function presetView(p: ProviderPreset): PresetView {
  return {
    id: p.id,
    group: group(p.group),
    name: p.displayName,
    description: p.description,
    type: p.type,
    baseUrl: p.baseUrl,
    fields: p.fields.map(f => ({ name: f.name, label: f.label, required: f.required, placeholder: f.placeholder, modes: f.modes, multiline: f.multiline })),
    docsUrl: p.docsUrl,
    keyUrl: p.keyUrl,
    defaultModels: p.defaultModels.map(m => ({ upstream: m.upstreamModel, name: m.displayName || m.upstreamModel, contextWindow: Number(m.contextWindow) })),
    icon: p.icon || p.displayName.slice(0, 2).toUpperCase(),
    discoversModels: p.discoversModels,
    local: p.local,
    options: p.options.map(o => ({
      name: o.name,
      label: o.label,
      kind: o.kind === 'number' || o.kind === 'select' ? o.kind : 'text',
      choices: o.choices.map(c => ({ value: c.value, label: c.label, globalOnly: c.globalOnly })),
      defaultValue: o.defaultValue,
      placeholder: o.placeholder,
      min: o.min,
      max: o.max,
      modes: o.modes,
      required: o.required
    })),
    builtin: p.builtin,
    billing: billing(p.billing),
    cloud: p.cloud
  }
}

export function searchSettingsView(s: SearchSettingsMsg | undefined): SearchSettings {
  return {
    defaultProviderId: s?.defaultProviderId || 'searxng',
    myProviderId: s?.myProviderId ?? '',
    effectiveProviderId: s?.effectiveProviderId || s?.defaultProviderId || 'searxng',
    editable: s?.editable ?? false
  }
}

export function classifierView(c: Classifier | undefined): ClassifierSettings {
  return {
    enabled: c?.enabled ?? false,
    providerId: c?.providerId ?? '',
    endpoint: c?.endpoint ?? '',
    model: c?.model ?? '',
    minProbability: c?.minProbability ?? 0.8,
    minMargin: c?.minMargin ?? 0.15,
    onUncertain: c?.onUncertain === 'ask' ? 'ask' : 'next',
    timeoutMs: c?.timeoutMs ?? 3000,
    llmModel: c?.llmModel ?? ''
  }
}

const CHOICE_NAMES = {
  [ClassifierChoice.UNSPECIFIED]: 'default',
  [ClassifierChoice.NONE]: 'none',
  [ClassifierChoice.PROVIDER]: 'provider'
} as const

export function myClassifierView(r: Pick<GetMyClassifierResponse, 'mine' | 'defaultProviderId' | 'defaultLlmModel'>): MyClassifier {
  const choice = CHOICE_NAMES[r.mine?.choice ?? ClassifierChoice.UNSPECIFIED] ?? 'default'
  return {
    mine: { choice, providerId: choice === 'provider' ? r.mine?.providerId ?? '' : '', llmModel: r.mine?.llmModel ?? '' },
    defaultProviderId: r.defaultProviderId,
    defaultLlmModel: r.defaultLlmModel
  }
}

const CHOICE_PROTO = { default: ClassifierChoice.UNSPECIFIED, none: ClassifierChoice.NONE, provider: ClassifierChoice.PROVIDER } as const

export function slotsView(s: Slots | undefined): ModelSlots {
  return { main: s?.main ?? '', small: s?.small ?? '', plan: s?.plan ?? '', title: s?.title ?? '' }
}

export class ConnectProvidersApi implements ProvidersApi {
  private client

  constructor(transport: Transport) {
    this.client = getServiceClient(ProviderService, transport)
  }

  async presets() {
    const r = await this.client.listPresets({})
    return {
      presets: r.presets.map(presetView),
      protocols: r.protocols.map(p => ({ id: p.id, group: group(p.group), label: p.label, baseUrlHint: p.baseUrlHint }))
    }
  }

  async list() {
    const r = await this.client.listProviders({})
    return { providers: r.providers.map(providerView), types: r.types, canManageGlobal: r.canManageGlobal, priceCatalog: priceCatalogView(r.priceCatalog) }
  }

  async create(d: Parameters<ProvidersApi['create']>[0]) {
    const r = await this.client.createProvider({
      scope: d.scope === 'global' ? ProviderScope.GLOBAL : ProviderScope.PERSONAL,
      presetId: d.presetId ?? '',
      group: d.presetId ? '' : d.group ?? '',
      type: d.type ?? '',
      displayName: d.name ?? '',
      baseUrl: d.baseUrl ?? '',
      apiKey: d.apiKey ?? '',
      headers: d.headers ?? {},
      allowPrivateNetwork: d.scope === 'global' && !!d.allowPrivateNetwork,
      options: d.options ?? {}
    })
    return providerView(r.provider!)
  }

  async update(id: string, p: Parameters<ProvidersApi['update']>[1]) {
    const r = await this.client.updateProvider({
      id,
      type: p.type,
      displayName: p.name,
      baseUrl: p.baseUrl,
      apiKey: p.apiKey,
      headers: p.headers ? { values: p.headers } : undefined,
      enabled: p.enabled,
      allowPrivateNetwork: p.allowPrivateNetwork,
      options: p.options ? { values: p.options } : undefined
    })
    return providerView(r.provider!)
  }

  async addCredential(id: string, apiKey: string, label?: string) {
    return providerView((await this.client.addProviderCredential({ providerId: id, apiKey, label: label ?? '' })).provider!)
  }

  async updateCredential(id: string, credentialId: string, patch: { apiKey?: string, label?: string, enabled?: boolean, priority?: number }) {
    return providerView((await this.client.updateProviderCredential({ providerId: id, credentialId, ...patch })).provider!)
  }

  async deleteCredential(id: string, credentialId: string) {
    return providerView((await this.client.deleteProviderCredential({ providerId: id, credentialId })).provider!)
  }

  async remove(id: string) {
    await this.client.deleteProvider({ id })
  }

  async discover(id: string) {
    const r = await this.client.discoverModels({ providerId: id })
    return r.models.map(m => ({ upstream: m.upstreamModel, name: m.displayName, contextWindow: Number(m.contextWindow), modelIds: m.modelIds }))
  }

  async test(id: string) {
    const r = await this.client.testProvider({ providerId: id })
    return { ok: r.ok, message: r.message, modelCount: r.modelCount }
  }

  async addModel(providerId: string, m: Parameters<ProvidersApi['addModel']>[1]) {
    await this.client.addModel({
      providerId,
      upstreamModel: m.upstream,
      displayName: m.name ?? '',
      id: m.id ?? '',
      contextWindow: BigInt(m.contextWindow ?? 0)
    })
  }

  async setModelEfforts(modelId: string, efforts: EffortName[], defaultEffort?: EffortName | '') {
    await this.client.setModelEfforts({
      modelId,
      efforts: efforts.map(e => EFFORT_PB[e]),
      ...(defaultEffort !== undefined && { defaultEffort: defaultEffort ? EFFORT_PB[defaultEffort] : Effort.UNSPECIFIED })
    })
  }

  async setModelPricing(modelId: string, pricing: ModelPriceView | null) {
    await this.client.setModelPricing({ modelId, pricing: pricing ? { input: pricing.input, output: pricing.output, cacheRead: pricing.cacheRead ?? 0, cacheWrite: pricing.cacheWrite ?? 0 } : undefined })
  }

  async acceptModelPriceChange(modelId: string) {
    await this.client.acceptModelPriceChange({ modelId })
  }

  async refreshModelPrices() {
    const r = await this.client.refreshModelPrices({})
    return { ok: r.ok, message: r.message, updated: r.updated, held: r.held, catalog: priceCatalogView(r.priceCatalog) }
  }

  async removeModel(modelId: string) {
    await this.client.removeModel({ modelId })
  }

  async getSlots() {
    const r = await this.client.getSlots({})
    return { slots: slotsView(r.slots), editable: r.editable, defaults: slotsView(r.defaults) }
  }

  async setSlots(s: ModelSlots) {
    return slotsView((await this.client.setSlots({ slots: s })).slots)
  }

  async getClassifier() {
    return classifierView((await this.client.getClassifier({})).classifier)
  }

  async setClassifier(c: ClassifierSettings) {
    return classifierView((await this.client.setClassifier({ classifier: c })).classifier)
  }

  async getMyClassifier() {
    return myClassifierView(await this.client.getMyClassifier({}))
  }

  async getSearch() {
    return searchSettingsView((await this.client.getSearch({})).settings)
  }

  async setSearchDefault(providerId: string) {
    return searchSettingsView((await this.client.setSearchDefault({ providerId })).settings)
  }

  async setMySearch(providerId: string) {
    return searchSettingsView((await this.client.setMySearch({ providerId })).settings)
  }

  async setMyClassifier(o: ClassifierOverride) {
    return myClassifierView(await this.client.setMyClassifier({ mine: { choice: CHOICE_PROTO[o.choice], providerId: o.providerId, llmModel: o.llmModel } }))
  }
}
