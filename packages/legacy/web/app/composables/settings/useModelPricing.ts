import { parseAmount } from '~/lib/providers/amount'
import { computed, ref } from 'vue'
import type { ModelPriceView, ProviderModelView } from '~/lib/providers/types'
import type { ProviderMutations } from './useProviderCard'

type PriceDraft = { id: string } & Record<keyof ModelPriceView, string>

/**
 * @param card Run price changes with the card's pending state, errors and catalog refresh.
 * @returns One editable price per provider and actions to save, clear or accept a held price.
 */
export function useModelPricing(card: ProviderMutations) {
  const providers = useProvidersStore()
  const draft = ref<PriceDraft>()
  const fields = [
    { key: 'input', label: tt('Input'), placeholder: '' },
    { key: 'output', label: tt('Output'), placeholder: '' },
    { key: 'cacheRead', label: tt('Cache read'), placeholder: 'as input' },
    { key: 'cacheWrite', label: tt('Cache write'), placeholder: 'as input' }
  ] as const

  // A fully blank draft explicitly sets no price. Optional cache rates inherit the input rate.
  const patch = computed<ModelPriceView | null | undefined>(() => {
    const value = draft.value
    if (!value) return
    if (fields.every(({ key }) => !value[key].trim())) return null
    const input = parseAmount(value.input)
    const output = parseAmount(value.output)
    const cacheRead = parseAmount(value.cacheRead)
    const cacheWrite = parseAmount(value.cacheWrite)
    if (input == null || output == null || cacheRead === null || cacheWrite === null) return
    return { input, output, cacheRead, cacheWrite }
  })

  const priceKey = (id: string) => `price:${id}`
  const methods = {
    pending: (id: string) => card.busy.has(priceKey(id)),
    toggle({ id, pricing }: ProviderModelView) {
      if (draft.value?.id === id) {
        draft.value = undefined
        return
      }
      const next = { id, input: '', output: '', cacheRead: '', cacheWrite: '' }
      for (const { key } of fields) next[key] = String(pricing?.[key] ?? '')
      draft.value = next
    },
    async commit(id: string, action: 'save' | 'accept') {
      const editor = draft.value
      const value = patch.value
      const before = editor && { ...editor }
      if (action === 'save' && (editor?.id !== id || value === undefined)) return
      await card.mutate(priceKey(id), () => action === 'accept'
        ? providers.acceptModelPriceChange({ modelId: id })
        : providers.setModelPricing({ modelId: id, pricing: value ?? undefined }), () => {
        if (!before || editor?.id !== id || editor !== draft.value) return
        if (fields.every(({ key }) => editor[key] === before[key])) draft.value = undefined
      })
    }
  }
  return { priceDraft: draft, priceFields: fields, priceValid: computed<boolean>(() => patch.value !== undefined), prices: methods }
}
