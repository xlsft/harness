import { parseAmount } from '~/lib/providers/amount'
import { computed, reactive, readonly, ref, shallowRef } from 'vue'
import { useFormSubmission } from '~/composables/forms/useFormSubmission'
import type { AddImageModelInput, ImageModelPatch, ImageModelView, ImagePricingView, ImageProviderView, ImageSettingsView } from '~/lib/images/types'
import { tt } from '~~/modules/locales/runtime'

type PriceDraft = { id: string } & Record<keyof ImagePricingView, string>

function resolveImageApi(api?: string) {
  if (api === 'gemini') return { kind: tt('Gemini and Imagen image models'), example: 'gemini-2.5-flash-image' }
  if (api === 'openrouter') return { kind: tt('Image models through OpenRouter'), example: 'google/gemini-2.5-flash-image' }
  return { kind: tt('OpenAI-compatible image models'), example: 'gpt-image-1' }
}

function resolveGroups(catalog?: ImageSettingsView) {
  if (!catalog) return []
  const rows = new Map(catalog.providers.map(p => [p.id, [] as ImageModelView[]]))
  const orphans = new Map<string, ImageModelView[]>()
  for (const model of catalog.models) {
    const group = rows.get(model.providerId) ?? orphans.get(model.providerId) ?? []
    if (!rows.has(model.providerId)) orphans.set(model.providerId, group)
    group.push(model)
  }
  const out = catalog.providers.map((p) => {
    const models = rows.get(p.id)!
    const { kind, example } = resolveImageApi(p.api)
    return { key: p.id, example, provider: p as ImageProviderView | null, name: p.name, models, about: models.length ? tt('{0} · {1} added', [kind, models.length]) : tt('{0} · none added yet', [kind]) }
  })
  for (const [key, models] of orphans) {
    out.push({ key, example: '', provider: null, name: models[0]!.providerName || tt('Removed provider'), models, about: tt('Existing image models') })
  }
  return out
}

/**
 * Coordinate creation, row changes and the single open price editor.
 * @returns Provider groups, editor actions and the submission lock shared with image preferences.
 */
export function useImageModelEditors() {
  const images = useImagesStore()
  const view = shallowRef<ImageSettingsView>()
  const adding = ref<string>()
  const pricing = ref<PriceDraft>()
  const groups = computed(() => resolveGroups(view.value))
  const priceFields = [
    { key: 'perImage', label: tt('Per image, USD') },
    { key: 'input', label: tt('Input per 1M tokens') },
    { key: 'output', label: tt('Output per 1M tokens') }
  ] as const

  async function loadModels() {
    const catalog = await images.settings()
    view.value = catalog
    const editor = pricing.value
    if (editor && !catalog.models.some(model => model.id === editor.id && model.editable)) pricing.value = undefined
  }

  const submission = useFormSubmission(async () => {
    const editor = pricing.value
    if (!editor) return
    const next: ImagePricingView = { perImage: 0, input: 0, output: 0 }
    for (const { key } of priceFields) {
      const amount = parseAmount(editor[key])
      if (amount === null) throw new Error(tt('Enter zero or a positive amount using a decimal point or comma.'))
      next[key] = amount ?? 0
    }
    await update(editor.id, { pricing: next })
    if (pricing.value === editor) pricing.value = undefined
  })

  async function update(id: string, patch: ImageModelPatch) {
    const next = await images.update(id, patch)
    const catalog = view.value
    if (catalog) view.value = { ...catalog, models: catalog.models.map(row => row.id === id ? next : row) }
  }

  const editors = {
    toggle(providerId: string, change: { upstream: string, name: string, enabled: boolean }) {
      return submission.run(async () => {
        const existing = view.value?.models.find(model => model.providerId === providerId && model.upstreamModel === change.upstream)
        if (existing) return update(existing.id, { enabled: change.enabled })
        if (!change.enabled) return
        await images.add({ providerId, upstreamModel: change.upstream, name: change.name })
        await loadModels()
      })
    },
    add(input: AddImageModelInput) {
      return submission.run(async () => {
        await images.add(input)
        adding.value = undefined
        await loadModels()
      })
    },
    patch(id: string, patch: ImageModelPatch) {
      return submission.run(() => update(id, patch))
    }
  }

  const price = reactive({
    draft: readonly(pricing),
    fields: priceFields,
    edit(model: ImageModelView) {
      const next = { id: model.id, perImage: '', input: '', output: '' }
      for (const { key } of priceFields) next[key] = String(model.pricing?.[key] ?? 0)
      pricing.value = next
    },
    cancel() {
      pricing.value = undefined
    },
    set(id: string, key: keyof ImagePricingView, value = '') {
      if (pricing.value?.id === id) pricing.value = { ...pricing.value, [key]: value }
    },
    save: submission.submit
  })

  return { view, loadModels, groups, adding, price, editors, run: submission.run, pending: submission.pending, error: submission.error }
}
