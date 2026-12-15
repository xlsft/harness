import { computed, ref } from 'vue'
import type { ModelPriceView, ProviderModelView } from '~/lib/providers/types'
import type { useProviderCard } from './useProviderCard'

type PriceDraft = { id: string } & Record<keyof ModelPriceView, string>

/**
 * @param run Share the provider card's pending key and error reporting.
 * @param changed Refresh the provider list after the server accepts a price change.
 * @returns One editable price per provider and actions to save, clear or accept a held price.
 */
export function useModelPricing(run: ReturnType<typeof useProviderCard>['run'], changed: () => void) {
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
    if (!value.input.trim() || !value.output.trim()) return
    return {
      input: Number(value.input),
      output: Number(value.output),
      cacheRead: value.cacheRead.trim() ? Number(value.cacheRead) : undefined,
      cacheWrite: value.cacheWrite.trim() ? Number(value.cacheWrite) : undefined
    }
  })

  const methods = {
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
      if (action === 'save' && (editor?.id !== id || value === undefined)) return
      const ok = await run(`price:${id}`, () => action === 'accept'
        ? providers.acceptModelPriceChange(id)
        : providers.setModelPricing(id, value ?? null))
      if (!ok) return
      if (editor?.id === id && editor === draft.value) draft.value = undefined
      changed()
    }
  }
  return { priceDraft: draft, priceFields: fields, priceValid: computed<boolean>(() => patch.value !== undefined), prices: methods }
}
