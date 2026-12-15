<script setup lang="ts">
import { useConnectionCatalog } from '~/composables/settings/useConnectionCatalog'
import { useTrackerAuthorization } from '~/composables/settings/useConnectionAuthorization'
import { AUTH_LABELS, TrackerConnectionScope, providerTile, type KnowledgeCapabilities, type KnowledgeConnection, type TrackerCapabilities, type TrackerConnection } from '~/lib/issues/types'
import { PROVIDER_LOGOS } from '~/utils/providerLogos'

type Connection = TrackerConnection | KnowledgeConnection

const props = defineProps<{ variant: 'tracker' | 'knowledge' }>()
const { groups, trackers, confirming, error, refresh, toggle, remove } = useConnectionCatalog(props.variant)
const { notes, authorize, test } = useTrackerAuthorization(props.variant, refresh)
const editor = ref<{ scope: TrackerConnectionScope, provider: string, connection?: Connection }>()
const knowledge = props.variant === 'knowledge'

function describeProvider(capability?: TrackerCapabilities | KnowledgeCapabilities) {
  if (!capability) return knowledge ? tt('No longer offered here') : tt('No longer offered by this server')
  const ways = capability.authMethods.map(m => AUTH_LABELS[m]).filter(Boolean).join(', ')
  if (!('borrowFrom' in capability)) return tt('Issues for boards; sign-in: {0}.', [ways])
  const borrow = capability.borrowFrom.map(id => trackers.value.providers.find(p => p.provider === id)?.displayName ?? id).join(', ')
  let signIn = tt('sign-in: {0}', [ways])
  if (borrow) signIn = ways ? tt('sign-in: {0}, or that of a {1} connection', [ways, borrow]) : tt('sign-in of a {0} connection', [borrow])
  return [capability.description, signIn].filter(Boolean).join(' · ')
}

function describe(connection: Connection) {
  const source = 'query' in connection ? connection : undefined
  const signIn = source?.borrow?.id
    ? tt('signs in as {0}', [source.borrowName || source.borrow.id])
    : [connection.baseUrl, connection.auth ? AUTH_LABELS[connection.auth] : ''].filter(Boolean).join(' · ')
  return [connection.capabilities?.displayName, signIn, source?.query].filter(Boolean).join(' · ')
}

function status(connection: Connection) {
  const note = notes.value[connection.id]
  if (note) return note
  if (!connection.enabled) return tt('Disabled')
  return connection.lastError || (connection.healthy ? tt('Working') : tt('Not tested yet'))
}

function describeScope(local: boolean) {
  if (local) return knowledge
    ? tt('Only you read these. Credentials are in the system keychain and requests go from this device. Never synced.')
    : tt('Credentials are in the system keychain and requests go from this device, so instances behind a VPN work. Never synced.')
  return knowledge
    ? tt('Kept on the server, which makes the requests. Everyone can search them; the credentials never reach them.')
    : tt('Kept encrypted on the server, which makes the requests. Usable by everyone on their boards; the credentials never reach them.')
}

const sections = computed(() => groups.value.map(({ scope, editable, providers }) => {
  const local = scope === TrackerConnectionScope.DEVICE
  return {
    scope, editable, title: local ? tt('Local') : tt('Global'), description: describeScope(local),
    providers: providers.map(({ provider, capability, connections }) => {
      const name = capability?.displayName ?? provider
      const draft = editor.value?.scope === scope && editor.value.provider === provider ? editor.value : undefined
      return {
        provider, name, capability, connections, draft,
        monogram: providerTile(capability?.logo ?? '', name, PROVIDER_LOGOS),
        description: describeProvider(capability)
      }
    })
  }
}))
</script>

<template>
  <UiSettingsSection
    :title="knowledge ? tt('Knowledge sources') : tt('Issue trackers')"
    :description="knowledge
      ? tt('Connect wikis and knowledge bases. Knowledge and the agents read their documents live; nothing of them is stored. A source can use the sign-in of an issue tracker connection of the same vendor.')
      : tt('Connect external issue trackers. Board stages pull issues from them and update them. Their documents are knowledge sources of their own, in Knowledge sources.')"
  >
    <UiNotice
      v-if="error"
      variant="error"
      appearance="outline"
      class="mb-3"
    >
      {{ error }}
    </UiNotice>

    <section
      v-for="group in sections"
      :key="group.scope"
      :aria-label="group.title"
      class="mb-8 flex flex-col"
    >
      <h3 class="m-0 text-[13px] font-semibold text-strong">
        {{ group.title }}
      </h3>
      <p class="m-0 mt-1 mb-3 text-[12px] text-muted">
        {{ group.description }}
      </p>
      <div class="overflow-hidden border border-default">
        <div
          v-for="(item, index) in group.providers"
          :key="item.provider"
          class="flex flex-col"
          :class="{ 'border-t border-default': index > 0 }"
        >
          <SettingsProviderPreset
            :monogram="item.monogram"
            :name="item.name"
            :description="item.description"
            :docs-url="item.capability?.docsUrl"
            :connected="!!item.connections.length"
            :admin-only="!group.editable"
            :can-connect="!!item.capability && (!item.draft || !!item.draft.connection)"
            @connect="editor = { scope: group.scope, provider: item.provider }"
          />
          <SettingsConnectionsRow
            v-for="c in item.connections"
            :key="c.id"
            :connection="c"
            :monogram="item.monogram"
            :description="describe(c)"
            :status="status(c)"
            :editable="group.editable"
            :confirming="confirming === c.id"
            @authorize="authorize(c)"
            @test="test(c)"
            @edit="editor = { scope: c.scope, provider: c.provider, connection: c }"
            @toggle="toggle(c)"
            @remove="remove(c)"
          />
          <SettingsConnectionsForm
            v-if="item.draft"
            :key="item.draft.connection?.id"
            v-bind="item.draft"
            :variant="variant"
            :capability="item.capability"
            :trackers="trackers.connections"
            :refresh="refresh"
            @close="editor = undefined"
          />
        </div>
      </div>
    </section>
  </UiSettingsSection>
</template>
