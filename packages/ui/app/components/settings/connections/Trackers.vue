<script setup lang="ts">
// Settings > Issue trackers: external trackers as providers. Personal connections stay on this device, with their credentials in the
// system keychain; company ones are the server's, for admins to manage. Secrets are write-only and never come back here. Everything a
// provider needs in the form comes from its capabilities, so adding a provider touches no Vue file (docs/design/tracker.md).
import { openExternal } from '~~/modules/platform/desktop'
import { PROVIDER_LOGOS } from '~/utils/providerLogos'
import { errorText } from '~/lib/error'
import { AUTH_LABELS, TrackerAuthMethod, TrackerConnectionScope, providerTile, type TrackerCapabilities, type TrackerConnection } from '~/lib/issues/types'

const trackersStore = useTrackersStore()
const usersStore = useUsersStore()
const connections = ref<TrackerConnection[]>([])
const providers = ref<TrackerCapabilities[]>([])
const isAdmin = ref(false)
const error = ref('')
const notes = ref<Record<string, string>>({})
const confirming = ref('')

const editor = ref<{ scope: TrackerConnectionScope, provider: string, connection?: TrackerConnection }>()

async function refresh() {
  if (!trackersStore.connected) return
  try {
    const r = await trackersStore.listConnections()
    connections.value = r.connections
    providers.value = r.providers
    isAdmin.value = await usersStore.isAdmin().catch(() => false)
    error.value = ''
  } catch (e) {
    error.value = errorText(e)
  }
}
onMounted(refresh)
watch(() => trackersStore.connection, refresh)

const device = computed(() => connections.value.filter(c => c.scope === TrackerConnectionScope.DEVICE))
const company = computed(() => connections.value.filter(c => c.scope === TrackerConnectionScope.ADMIN))
const capabilityOf = (provider: string) => providers.value.find(p => p.provider === provider)
const monogram = (provider: string) => {
  const c = capabilityOf(provider)
  return providerTile(c?.logo ?? '', c?.displayName ?? provider, PROVIDER_LOGOS)
}

// One row per tracker the server supports, plus any a connection uses that it no longer lists; the connections of each
// sit under its row, like the providers in Settings > Models.
function kinds(list: TrackerConnection[]): { provider: string, displayName: string, capabilities?: TrackerCapabilities }[] {
  const out: { provider: string, displayName: string, capabilities?: TrackerCapabilities }[] = providers.value.map(p => ({ provider: p.provider, displayName: p.displayName, capabilities: p }))
  for (const c of list) {
    if (!out.some(k => k.provider === c.provider)) out.push({ provider: c.provider, displayName: c.provider })
  }
  return out
}
// What a tracker gives, and how it signs in, from what the server says it supports.
function about(k: { capabilities?: TrackerCapabilities }) {
  const p = k.capabilities
  if (!p) return tt('No longer offered by this server')
  const ways = p.authMethods.map(m => AUTH_LABELS[m]).filter(Boolean).join(', ')
  return tt('Issues for boards; sign-in: {0}.', [ways])
}

async function test(c: TrackerConnection) {
  notes.value[c.id] = tt('Testing…')
  try {
    const r = await trackersStore.testConnection(c.scope, { id: c.id })
    notes.value[c.id] = r.ok ? tt('Signed in as {0}', [r.displayName || r.login]) : r.error
    await refresh()
  } catch (e) {
    notes.value[c.id] = errorText(e)
  }
}

async function setEnabled(c: TrackerConnection, enabled: boolean) {
  try {
    await trackersStore.saveConnection(c.scope, { id: c.id, provider: c.provider, name: c.name, baseUrl: c.baseUrl, auth: c.auth, login: c.login, oauthClientId: c.oauthClientId, enabled, allowPrivateNetwork: c.allowPrivateNetwork, options: { ...c.options } })
    await refresh()
  } catch (e) {
    error.value = errorText(e)
  }
}

async function remove(c: TrackerConnection) {
  if (confirming.value !== c.id) {
    confirming.value = c.id
    return
  }
  try {
    await trackersStore.deleteConnection(c.scope, c.id)
    confirming.value = ''
    await refresh()
  } catch (e) {
    error.value = errorText(e)
  }
}

let timer: ReturnType<typeof setTimeout> | undefined
onBeforeUnmount(() => clearTimeout(timer))

async function authorize(c: TrackerConnection) {
  try {
    const { url, flowId } = await trackersStore.startOAuth(c.scope, c.id)
    await openExternal(url)
    notes.value[c.id] = tt('Waiting for the browser…')
    if (!flowId) return
    const poll = async () => {
      const r = await trackersStore.oauthStatus(flowId)
      if (!r.done) {
        timer = setTimeout(poll, 1500)
        return
      }
      notes.value[c.id] = r.error || tt('Authorized')
      await refresh()
    }
    await poll()
  } catch (e) {
    notes.value[c.id] = errorText(e)
  }
}

const describe = (c: TrackerConnection) => [c.capabilities?.displayName, c.baseUrl, c.auth ? AUTH_LABELS[c.auth] : ''].filter(Boolean).join(' · ')
const status = (c: TrackerConnection) => !c.enabled ? tt('Disabled') : c.lastError || (c.healthy ? tt('Working') : tt('Not tested yet'))
</script>

<template>
  <div>
    <h2 class="set-h">
      {{ tt('Issue trackers') }}
    </h2>
    <p class="set-sub">
      {{ tt('Connect external issue trackers. Board stages pull issues from them and update them. Their documents are knowledge sources of their own, in Knowledge sources.') }}
    </p>
    <UiNotice
      v-if="error"
      variant="error"
      appearance="outline"
      class="mb-3"
    >
      {{ error }}
    </UiNotice>

    <template
      v-for="group in [{ title: tt('Local'), about: tt('Credentials are in the system keychain and requests go from this device, so instances behind a VPN work. Never synced.'), list: device, scope: TrackerConnectionScope.DEVICE, show: true }, { title: tt('Global'), about: tt('Kept encrypted on the server, which makes the requests. Usable by everyone on their boards; the credentials never reach them.'), list: company, scope: TrackerConnectionScope.ADMIN, show: isAdmin || company.length > 0 }]"
      :key="group.scope"
    >
      <section
        v-if="group.show"
        :aria-label="group.title"
        class="mb-8 flex flex-col"
      >
        <h3 class="m-0 text-[13px] font-semibold text-strong">
          {{ group.title }}
        </h3>
        <p class="m-0 mt-1 mb-3 text-[12px] text-muted">
          {{ group.about }}
        </p>
        <div class="overflow-hidden border border-default">
          <div
            v-for="(k, ki) in kinds(group.list)"
            :key="k.provider"
            class="flex flex-col"
            :class="{ 'border-t border-default': ki > 0 }"
          >
            <SettingsProviderPreset
              :monogram="monogram(k.provider)"
              :name="k.displayName"
              :description="about(k)"
              :docs-url="k.capabilities?.docsUrl"
              :connected="group.list.some(c => c.provider === k.provider)"
              :admin-only="group.scope !== TrackerConnectionScope.DEVICE && !isAdmin"
              :can-connect="!!k.capabilities && !(editor?.scope === group.scope && editor.provider === k.provider && !editor.connection)"
              @connect="editor = { scope: group.scope, provider: k.provider }"
            />
            <div
              v-for="c in group.list.filter(x => x.provider === k.provider)"
              :key="c.id"
              class="flex items-center gap-3 border-t border-default py-2.5 pr-3 pl-[52px]"
            >
              <SettingsMonogram
                :text="monogram(c.provider)"
                :dim="!c.enabled"
              />
              <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                <span class="flex items-center gap-2 text-[12.5px] text-strong">
                  {{ c.name }}
                  <span
                    v-if="!c.enabled"
                    class="text-[11px] text-dimmed"
                  >{{ tt('disabled') }}</span>
                </span>
                <span class="truncate text-[11.5px] text-muted">{{ describe(c) }}</span>
                <span
                  class="truncate text-[11.5px]"
                  :class="c.lastError ? 'text-bad' : 'text-muted'"
                >{{ notes[c.id] || status(c) }}</span>
              </span>
              <template v-if="group.scope === TrackerConnectionScope.DEVICE || isAdmin">
                <UiButton
                  v-if="c.auth === TrackerAuthMethod.OAUTH"
                  size="sm"
                  @click="authorize(c)"
                >
                  {{ c.hasSecret ? tt('Authorize again') : tt('Authorize') }}
                </UiButton>
                <UiButton
                  size="sm"
                  @click="test(c)"
                >
                  {{ tt('Test') }}
                </UiButton>
                <UiButton
                  size="sm"
                  @click="editor = { scope: c.scope, provider: c.provider, connection: c }"
                >
                  {{ tt('Change') }}
                </UiButton>
                <UiButton
                  size="sm"
                  @click="setEnabled(c, !c.enabled)"
                >
                  {{ c.enabled ? tt('Disable') : tt('Enable') }}
                </UiButton>
                <UiButton
                  size="sm"
                  tone="danger"
                  :aria-label="tt('Remove {0}', [c.name])"
                  @click="remove(c)"
                >
                  {{ confirming === c.id ? tt('Remove for good') : tt('Remove') }}
                </UiButton>
              </template>
            </div>
            <SettingsConnectionsForm
              v-if="editor?.scope === group.scope && editor.provider === k.provider"
              :key="editor.connection?.id"
              v-bind="editor"
              variant="tracker"
              :capability="k.capabilities"
              :refresh="refresh"
              @close="editor = undefined"
            />
          </div>
        </div>
      </section>
    </template>
  </div>
</template>
