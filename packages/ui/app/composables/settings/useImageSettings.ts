import { computed, onMounted, ref, shallowRef } from 'vue'
import type { ImageModelView } from '~/lib/images/types'
import { tt } from '~~/modules/locales/runtime'
import type { LocalProvider } from '~~/modules/rpc/runtime/localModels'
import { useImageModelEditors } from './useImageModelEditors'

/**
 * Coordinate server models and the independent personal and device choices.
 * @param props Server-only screens skip device configuration and user preferences.
 * @returns Model editors, provider metadata, choices and actions sharing the section lock.
 */
export function useImageSettings(props: { serverOnly?: boolean }) {
  const images = useImagesStore()
  const models = useModelsStore()
  const providers = useProvidersStore()
  const preferences = usePreferencesStore()
  const session = useSessionStore()
  const { view, loadModels, run, ...catalog } = useImageModelEditors()

  const mine = ref<string>('')
  const icons = shallowRef<Record<string, string>>({})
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

  async function loadIcons() {
    try {
      const [list, presets] = await providers.readCatalog()
      const byPreset = Object.fromEntries(presets.presets.map(x => [x.id, x.icon]))
      icons.value = Object.fromEntries(list.providers.map(x => [x.id, byPreset[x.presetId] ?? '']))
    } catch {
      // The provider name supplies the monogram when the preset catalog is unavailable.
    }
  }

  async function loadChoices() {
    await loadModels()
    if (!props.serverOnly && images.connected) mine.value = (await preferences.read()).imageModel
  }

  async function initialize() {
    void loadIcons()
    await loadChoices()
    if (props.serverOnly || !images.connected) return
    await session.refreshDeviceSettings()
    // An unreachable local catalog must not hide server and personal model choices.
    const local = await models.list().catch(() => ({ providers: [], disabledByPolicy: true }))
    localOff.value = local.disabledByPolicy
    localProviders.value = local.providers.filter(p => p.enabled && p.kind !== 'ollama')
    const match = /^local:([^/]+)\/(.+)$/.exec(activeDeviceModel.value)
    device.value = { provider: match?.[1] ?? '', model: match?.[2] ?? '' }
  }

  const actions = {
    setMine(id: string) {
      return run(async () => {
        mine.value = (await preferences.update({ imageModel: id })).imageModel
      })
    },
    setDevice(clear = false) {
      return run(async () => {
        const { provider, model } = device.value
        const imageModel = clear || !provider || !model.trim() ? '' : `local:${provider}/${model.trim()}`
        await session.updateDeviceSettings({ imageModel })
        if (clear && device.value.provider === provider && device.value.model === model) device.value = { provider: '', model: '' }
      })
    },
    setDefault(id: string) {
      return run(async () => {
        const selected = await images.setDefault(id)
        if (view.value) view.value = { ...view.value, defaultModel: selected }
      })
    },
    remove(id: string) {
      return run(async () => {
        await images.remove(id)
        await loadChoices()
      })
    }
  }

  onMounted(() => run(initialize))

  return { ...catalog, view, mine, icons, myOptions, defaultOptions, defaultName, localOptions, localProviders, localOff, device, activeDeviceModel, actions }
}
