<script setup lang="ts">
// Settings > Knowledge sources: wikis and knowledge bases Knowledge reads live, separate from issue trackers. Laid out like Issue
// trackers: personal connections on this device (keychain, requests from here, never synced), company ones on the server for admins.
// A source may use the sign-in of a tracker connection of the same scope whose provider it can borrow from, so nobody signs in twice.
// Everything comes from the providers' capabilities; adding a provider touches no Vue file (docs/design/tracker.md).
import { openExternal } from '~~/modules/platform/desktop'
import { PROVIDER_LOGOS } from '~/utils/providerLogos'
import { errorText } from '~/lib/error'
import {
  AUTH_LABELS,
  TrackerAuthMethod,
  TrackerConnectionScope,
  providerTile,
  type KnowledgeCapabilities,
  type KnowledgeConnection,
  type TrackerCapabilities,
  type TrackerConnection
} from '~/lib/issues/types'

const trackersStore = useTrackersStore()
const usersStore = useUsersStore()
const connections = ref<KnowledgeConnection[]>([])
const deviceProviders = ref<KnowledgeCapabilities[]>([])
const companyProviders = ref<KnowledgeCapabilities[]>([])
const trackers = ref<TrackerConnection[]>([])
const trackerProviders = ref<TrackerCapabilities[]>([])
const isAdmin = ref(false)
const error = ref('')
const notes = ref<Record<string, string>>({})
const confirming = ref('')

const editor = ref<{ scope: TrackerConnectionScope, provider: string, connection?: KnowledgeConnection }>()

async function refresh() {
  if (!trackersStore.connected) return
  try {
    const r = await trackersStore.listKnowledgeConnections()
    connections.value = r.connections
    deviceProviders.value = r.deviceProviders
    companyProviders.value = r.companyProviders
    const t = await trackersStore.listConnections().catch(() => ({ connections: [], providers: [] }))
    trackers.value = t.connections
    trackerProviders.value = t.providers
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
const providersOf = (scope: TrackerConnectionScope) => (scope === TrackerConnectionScope.DEVICE ? deviceProviders.value : companyProviders.value)
const capabilityOf = (scope: TrackerConnectionScope, provider: string) => providersOf(scope).find(p => p.provider === provider)
const trackerName = (provider: string) => trackerProviders.value.find(p => p.provider === provider)?.displayName ?? provider
const monogram = (scope: TrackerConnectionScope, provider: string) => {
  const c = capabilityOf(scope, provider)
  return providerTile(c?.logo ?? '', c?.displayName ?? provider, PROVIDER_LOGOS)
}

function kinds(scope: TrackerConnectionScope, list: KnowledgeConnection[]): { provider: string, displayName: string, capabilities?: KnowledgeCapabilities }[] {
  const out: { provider: string, displayName: string, capabilities?: KnowledgeCapabilities }[] = providersOf(scope).map(p => ({ provider: p.provider, displayName: p.displayName, capabilities: p }))
  for (const c of list) {
    if (!out.some(k => k.provider === c.provider)) out.push({ provider: c.provider, displayName: c.provider })
  }
  return out
}
// What a source gives and how it signs in: on its own, or with a tracker connection's sign-in.
function about(k: { capabilities?: KnowledgeCapabilities }) {
  const p = k.capabilities
  if (!p) return tt('No longer offered here')
  const ways = p.authMethods.map(m => AUTH_LABELS[m]).filter(Boolean).join(', ')
  const borrow = p.borrowFrom.map(trackerName).join(', ')
  const signIn = ways && borrow ? tt('sign-in: {0}, or that of a {1} connection', [ways, borrow]) : borrow ? tt('sign-in of a {0} connection', [borrow]) : tt('sign-in: {0}', [ways])
  return [p.description, signIn].filter(Boolean).join(' · ')
}

async function test(c: KnowledgeConnection) {
  notes.value[c.id] = tt('Testing…')
  try {
    const r = await trackersStore.testKnowledgeConnection(c.scope, { id: c.id })
    notes.value[c.id] = r.ok ? tt('Signed in as {0}', [r.displayName || r.login]) : r.error
    await refresh()
  } catch (e) {
    notes.value[c.id] = errorText(e)
  }
}

async function setEnabled(c: KnowledgeConnection, enabled: boolean) {
  try {
    await trackersStore.saveKnowledgeConnection(c.scope, {
      id: c.id, provider: c.provider, name: c.name, baseUrl: c.baseUrl, auth: c.auth, login: c.login, oauthClientId: c.oauthClientId, enabled, allowPrivateNetwork: c.allowPrivateNetwork,
      query: c.query, options: { ...c.options }, borrowConnectionId: c.borrow?.id ?? ''
    })
    await refresh()
  } catch (e) {
    error.value = errorText(e)
  }
}

async function remove(c: KnowledgeConnection) {
  if (confirming.value !== c.id) {
    confirming.value = c.id
    return
  }
  try {
    await trackersStore.deleteKnowledgeConnection(c.scope, c.id)
    confirming.value = ''
    await refresh()
  } catch (e) {
    error.value = errorText(e)
  }
}

let timer: ReturnType<typeof setTimeout> | undefined
onBeforeUnmount(() => clearTimeout(timer))

async function authorize(c: KnowledgeConnection) {
  try {
    const { url, flowId } = await trackersStore.startKnowledgeOAuth(c.scope, c.id)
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

const describe = (c: KnowledgeConnection) =>
  [c.capabilities?.displayName, c.borrow?.id ? tt('signs in as {0}', [c.borrowName || c.borrow.id]) : [c.baseUrl, c.auth ? AUTH_LABELS[c.auth] : ''].filter(Boolean).join(' · '), c.query].filter(Boolean).join(' · ')
const status = (c: KnowledgeConnection) => !c.enabled ? tt('Disabled') : c.lastError || (c.healthy ? tt('Working') : tt('Not tested yet'))
</script>

<template>
  <div>
    <h2 class="set-h">
      {{ tt('Knowledge sources') }}
    </h2>
    <p class="set-sub">
      {{ tt('Connect wikis and knowledge bases. Knowledge and the agents read their documents live; nothing of them is stored. A source can use the sign-in of an issue tracker connection of the same vendor.') }}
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
      v-for="group in [{ title: tt('Local'), about: tt('Only you read these. Credentials are in the system keychain and requests go from this device. Never synced.'), list: device, scope: TrackerConnectionScope.DEVICE, show: true }, { title: tt('Global'), about: tt('Kept on the server, which makes the requests. Everyone can search them; the credentials never reach them.'), list: company, scope: TrackerConnectionScope.ADMIN, show: isAdmin || company.length > 0 }]"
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
            v-for="(k, ki) in kinds(group.scope, group.list)"
            :key="k.provider"
            class="flex flex-col"
            :class="{ 'border-t border-default': ki > 0 }"
          >
            <SettingsProviderPreset
              :monogram="monogram(group.scope, k.provider)"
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
                :text="monogram(group.scope, c.provider)"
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
                  v-if="!c.borrow?.id && c.auth === TrackerAuthMethod.OAUTH"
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
              variant="knowledge"
              :capability="k.capabilities"
              :trackers="trackers"
              :refresh="refresh"
              @close="editor = undefined"
            />
          </div>
        </div>
      </section>
    </template>
  </div>
</template>
