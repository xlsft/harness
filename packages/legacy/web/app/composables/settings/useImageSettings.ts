import { computed, onMounted, ref, shallowRef } from 'vue'
import type { ImageModelView } from '~/lib/images/types'
import { tt } from '~~/modules/locales/runtime'
import type { LocalProvider } from '~~/modules/rpc/runtime/localModels'
import { useFormSubmission } from '~/composables/forms/useFormSubmission'
import { useImageModelEditors } from './useImageModelEditors'

/**
 * Coordinate server models and the independent personal and device choices.
 * @param props Server-only screens skip device configuration and user preferences.
 * @returns Model editors, provider metadata, choices and actions sharing the section lock.
 */
export function useImageSettings(props: { serverOnly?: boolean }) {
  const images = useImagesStore()
  const models = useModelsStore()
  const preferences = usePreferencesStore()
  const session = useSessionStore()
  const { view, loadModels, run, ...catalog } = useImageModelEditors()

  const mine = ref<string>('')
  const localProviders = shallowRef<LocalProvider[]>([])
  const localOff = ref<boolean>(false)
  const device = ref({ provider: '', model: '' })
  const activeDeviceModel = computed<string>(() => session.deviceSettings.imageModel)

  const modelOption = (model: ImageModelView) => ({ value: model.id, label: model.name, hint: model.providerName })
  const nameOf = (id: string) => view.value?.models.find(m => m.id === id)?.name ?? id
  const defaultName = computed(() => view.value?.defaultModel ? nameOf(view.value.defaultModel) : '')
  const myOptions = computed(() => [
    { value: '', label: tt('Server default'), hint: defaultName.value || tt('none') },
    ...(view.value?.models ?? []).filter(m => m.usable && m.enabled).map(modelOption)
  ])
  const defaultOptions = computed(() => [
    { value: '', label: tt('None') },
    ...(view.value?.models ?? []).filter(m => !m.personal && m.enabled).map(modelOption)
  ])
  const localOptions = computed(() => [
    { value: '', label: tt('None') },
    ...localProviders.value.map(p => ({ value: p.id, label: p.name || p.id, hint: p.baseUrl }))
  ])

  async function loadChoices() {
    await loadModels()
    if (images.connected) mine.value = (await preferences.read()).imageModel
  }

  async function initialize() {
    await loadChoices()
    if (props.serverOnly || !images.connected) return
    await session.refreshDeviceSettings()
    // An unreachable local catalog must not hide server and personal model choices.
    const local = await models.list().catch(() => ({ providers: [], disabledByPolicy: true }))
    localOff.value = local.disabledByPolicy
    const match = /^local:([^/]+)\/(.+)$/.exec(activeDeviceModel.value)
    // Keep the existing device choice until it is replaced, without offering unrelated chat endpoints.
    localProviders.value = local.providers.filter(p => p.enabled && (p.kind === 'images' || p.id === match?.[1]))
    device.value = { provider: match?.[1] ?? '', model: match?.[2] ?? '' }
  }

  const deviceSave = useFormSubmission(async () => {
    const { provider, model } = device.value
    if (!provider || !model.trim()) return
    await session.updateDeviceSettings({ imageModel: `local:${provider}/${model.trim()}` })
  })

  const actions = {
    refresh: () => run(loadChoices),
    connected(provider: LocalProvider) {
      localProviders.value = [...localProviders.value.filter(item => item.id !== provider.id), provider]
    },
    disconnected(id: string) {
      localProviders.value = localProviders.value.filter(item => item.id !== id)
      if (device.value.provider === id) device.value = { provider: '', model: '' }
    },
    setMine(id: string) {
      return run(async () => {
        mine.value = (await preferences.update({ imageModel: id })).imageModel
      })
    },
    chooseDevice(provider: string) {
      if (provider) {
        if (provider !== device.value.provider) device.value = { provider, model: '' }
        return
      }
      const current = device.value
      const model = current.model
      return deviceSave.run(async () => {
        if (!props.serverOnly) await session.updateDeviceSettings({ imageModel: '' })
        if (device.value === current && current.model === model) device.value = { provider: '', model: '' }
      })
    },
    setDevice: deviceSave.submit,
    setDefault(id: string) {
      return run(async () => {
        const selected = await images.setDefault(id)
        if (view.value) view.value = { ...view.value, defaultModel: selected }
      })
    },
    async remove(id: string) {
      if (catalog.pending.value) return false
      await run(async () => {
        await images.remove(id)
        await loadChoices()
      })
      return !catalog.error.value
    }
  }

  onMounted(() => run(initialize))

  return { ...catalog, devicePending: deviceSave.pending, deviceError: deviceSave.error, view, mine, myOptions, defaultOptions, defaultName, localOptions, localProviders, localOff, device, activeDeviceModel, actions }
}
