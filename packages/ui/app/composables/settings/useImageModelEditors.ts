import { computed, ref } from 'vue'
import { useFormSubmission } from '~/composables/forms/useFormSubmission'
import type { ImageModelPatch, ImageModelView, ImagePricingView, ImageProviderView, ImageSettingsView } from '~/lib/images/types'
import { tt } from '~~/modules/locales/runtime'

type PriceDraft = { id: string } & Record<keyof ImagePricingView, string>

function createDraft(providerId = '') {
  return { providerId, upstreamModel: '', name: '', perImage: '', roles: [] as string[] }
}

/**
 * Keep the two image model drafts independent while sharing the section's submission lock.
 * @returns Catalog state, editor actions and the submission runner for other image settings.
 */
export function useImageModelEditors() {
  const images = useImagesStore()
  const view = ref<ImageSettingsView>()
  const draft = ref<ReturnType<typeof createDraft>>(createDraft())
  const pricing = ref<PriceDraft>()
  const provider = computed<ImageProviderView | undefined>(() => view.value?.providers.find(row => row.id === draft.value.providerId))
  const priceFields = [
    { key: 'perImage', label: tt('Per image, USD') },
    { key: 'input', label: tt('Input per 1M tokens') },
    { key: 'output', label: tt('Output per 1M tokens') }
  ] as const

  async function loadModels() {
    view.value = await images.settings()
  }

  const submission = useFormSubmission(async () => {
    const { providerId, upstreamModel, name, perImage, roles } = draft.value
    const amount = Number(perImage)
    await images.add({
      providerId,
      upstreamModel: upstreamModel.trim(),
      name: name.trim() || undefined,
      roles: provider.value?.personal ? undefined : roles,
      pricing: perImage.trim() && Number.isFinite(amount) ? { perImage: amount, input: 0, output: 0 } : undefined
    })
    draft.value = createDraft()
    await loadModels()
  })

  async function update(id: string, patch: ImageModelPatch) {
    const next = await images.update(id, patch)
    if (view.value) view.value.models = view.value.models.map(row => row.id === id ? next : row)
  }

  const editors = {
    start(providerId = '') {
      draft.value = createDraft(providerId)
    },
    patch(id: string, patch: ImageModelPatch) {
      return submission.run(() => update(id, patch))
    },
    editPrice(model: ImageModelView) {
      const next = { id: model.id, perImage: '', input: '', output: '' }
      for (const { key } of priceFields) next[key] = String(model.pricing?.[key] ?? 0)
      pricing.value = next
    },
    savePrice() {
      return submission.run(async () => {
        const editor = pricing.value
        if (!editor) return
        const next: ImagePricingView = { perImage: 0, input: 0, output: 0 }
        for (const { key } of priceFields) next[key] = Number(editor[key]) || 0
        await update(editor.id, { pricing: next })
        if (pricing.value === editor) pricing.value = undefined
      })
    }
  }

  return { view, loadModels, draft, provider, pricing, priceFields, editors, ...submission }
}
