import { onScopeDispose, ref } from 'vue'
import { canRetry, useRecoveryStore } from '~/stores/recovery.store'
import { errorText } from '~/lib/error'
import type { ProviderView } from '~/lib/providers/types'
import { tt } from '~~/modules/locales/runtime'

/**
 * @param provider Current card whose name has already been confirmed.
 * @returns A removal operation scoped to that card and the current connection.
 */
export function useProviderRemoval(provider: () => ProviderView) {
  const providers = useProvidersStore()
  const connection = useConnectionStore()
  const disposed = ref(false)
  onScopeDispose(() => {
    disposed.value = true
  })

  return async function remove() {
    const { id, name, scope } = provider()
    const version = connection.version
    const current = () => !disposed.value && connection.version === version && provider().id === id && provider().name === name
    try {
      await providers.deleteProvider({ id })
      return true
    } catch (cause) {
      if (!current()) return false
      if (canRetry(cause)) {
        return useRecoveryStore().offer(cause, {
          title: tt('Remove provider'),
          explanation: tt('Check whether “{0}” still exists and retry removal if necessary?', [name]),
          destructive: true, current,
          async perform() {
            const list = await providers.list()
            if (!current()) return
            const existing = list.providers.find(row => row.id === id)
            if (!existing) return
            if (existing.name !== name || existing.scope !== scope) throw new Error(tt('The provider changed. Review it again.'))
            await providers.deleteProvider({ id })
          }
        })
      }
      if (scope !== 'global' || !errorText(cause).includes('Provider is used by model')) throw cause
      const list = await providers.list()
      if (!current()) return false
      const source = list.providers.find(row => row.id === id && row.name === name && row.scope === 'global')
      if (!list.canManageGlobal || !source?.models.length || source.group !== 'llm') throw cause
      const confirmedModelIds = source.models.map(model => model.id)
      const targets = list.providers.filter(row => row.id !== id && row.scope === 'global' && row.enabled && row.group === 'llm')
      return useRecoveryStore().offer(cause, {
        title: tt('Remove provider'),
        explanation: tt('Removing “{0}” affects everyone on this server. Move these models to another provider or delete them permanently. Moving preserves their IDs and upstream names. Check that the destination supports them.', [name])
          + '\n\n' + source.models.map(model => model.id + ' · ' + model.upstream).join('\n'),
        destructive: true, current,
        options: [
          ...targets.map(row => ({ label: tt('Move to {0} and remove the provider', [row.name + ' (' + row.id + ')']), value: 'move/' + row.id })),
          { label: tt('Delete all listed models and the provider'), value: 'delete' }
        ],
        async perform(choice) {
          await providers.deleteProvider({
            id, confirmedModelIds,
            resolution: choice === 'delete'
              ? { case: 'deleteModels', value: true }
              : { case: 'moveModelsTo', value: choice.slice('move/'.length) }
          })
        }
      })
    }
  }
}

/**
 * @param provider Provider whose saved model is being removed.
 * @returns A model deletion that reconciles an uncertain result before retrying.
 */
export function useModelRemoval(provider: () => ProviderView) {
  const providers = useProvidersStore()
  const connection = useConnectionStore()
  const disposed = ref(false)
  onScopeDispose(() => {
    disposed.value = true
  })

  return async function remove(modelId: string) {
    const source = provider()
    const model = source.models.find(row => row.id === modelId)
    if (!model) throw new Error(tt('The provider changed. Review it again.'))
    const version = connection.version
    const current = () => !disposed.value && version === connection.version && provider() === source && source.models.includes(model)
    try {
      await providers.removeModel({ modelId })
    } catch (cause) {
      if (!current() || !canRetry(cause)) throw cause
      const applied = await useRecoveryStore().offer(cause, {
        title: tt('Remove model'),
        explanation: tt('Check whether model {0} still exists on “{1}” and retry removal if necessary?', [modelId, source.name]),
        current, destructive: true,
        async perform() {
          const list = await providers.list()
          if (!current()) return
          const owner = list.providers.find(row => row.models.some(entry => entry.id === modelId))
          if (!owner) return
          const saved = owner.models.find(entry => entry.id === modelId)
          if (owner.id !== source.id || saved?.upstream !== model.upstream || saved?.name !== model.name) {
            throw new Error(tt('The provider changed. Review it again.'))
          }
          await providers.removeModel({ modelId })
        }
      })
      if (!applied) throw cause
    }
  }
}
