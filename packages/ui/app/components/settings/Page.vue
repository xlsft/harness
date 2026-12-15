<script setup lang="ts">
import type { ManagedPolicyView } from '~~/modules/rpc/runtime/types'

// Settings (the body of SettingsModal): sections on the left with a filter, the chosen one on the right
// (?settings=<section>). General edits the defaults the new-session screen starts from (the same localStorage key
// it remembers its last choices in).

const props = defineProps<{
  // The web console without a client: only what talks to the server itself.
  serverOnly?: boolean
}>()

const preferences = usePreferencesStore()
const modal = useSettingsModal()
const access = useAccess()

// Grouped like the nav shows them: you, this app, the AI services, the server (admins), the product.
const SECTIONS = [
  { key: 'account', label: tt('Account'), icon: 'lock', group: 'you' },
  { key: 'usage', label: tt('Usage'), icon: 'chart', group: 'you' },
  { key: 'appearance', label: tt('Appearance'), icon: 'palette', group: 'app' },
  { key: 'sessions', label: tt('Sessions'), icon: 'session', group: 'app' },
  { key: 'sandbox', label: tt('Sandbox'), icon: 'box', group: 'app' },
  { key: 'hooks', label: tt('Hooks'), icon: 'hook', group: 'app' },
  { key: 'memory', label: tt('Memory'), icon: 'doc', group: 'app' },
  { key: 'codehosts', label: tt('Code hosting'), icon: 'pull-request', group: 'app' },
  { key: 'trackers', label: tt('Issue trackers'), icon: 'tasks', group: 'app' },
  { key: 'knowledge', label: tt('Knowledge sources'), icon: 'page', group: 'app' },
  { key: 'hosts', label: tt('Always-on machines'), icon: 'box', group: 'app' },
  { key: 'remote', label: tt('Remote starts'), icon: 'relay', group: 'app' },
  { key: 'import', label: tt('Import'), icon: 'download', group: 'app' },
  { key: 'models', label: tt('Models'), icon: 'ai', group: 'ai' },
  { key: 'classifiers', label: tt('Auto mode checks'), icon: 'filter', group: 'ai' },
  { key: 'search', label: tt('Search'), icon: 'search', group: 'ai' },
  { key: 'speech', label: tt('Speech'), icon: 'mic', group: 'ai' },
  { key: 'images', label: tt('Images'), icon: 'image', group: 'ai' },
  { key: 'computer', label: tt('Computer use'), icon: 'monitor', group: 'ai' },
  { key: 'ssh', label: tt('SSH hosts'), icon: 'terminal', group: 'ai' },
  { key: 'users', label: tt('Users'), icon: 'list', group: 'server' },
  { key: 'roles', label: tt('Roles'), icon: 'shield', group: 'server' },
  { key: 'ldap', label: 'LDAP', icon: 'branch', group: 'server' },
  { key: 'sso', label: 'SSO', icon: 'globe', group: 'server' },
  { key: 'provisioning', label: tt('User sync (SCIM)'), icon: 'refresh', group: 'server' },
  { key: 'audit', label: tt('Audit log'), icon: 'history', group: 'server' },
  { key: 'policy', label: tt('Organization rules'), icon: 'flag', group: 'server' },
  { key: 'chat', label: tt('Chat apps'), icon: 'chat', group: 'server' },
  { key: 'about', label: tt('About'), icon: 'info', group: 'product' }
] as const
type Section = typeof SECTIONS[number]['key']

// Server sections follow what the user's role allows (the server enforces it too).
const CAPABILITY: Partial<Record<Section, string>> = { users: 'users.read', roles: 'roles.read', ldap: 'sign_in.read', sso: 'sign_in.read', provisioning: 'sign_in.read', audit: 'audit.read', policy: 'policy.read', chat: 'policy.write' }
// Without the right to read it, the managed policy still shows when it imposes something on this user.
const policyApplies = ref(false)
const managed = ref<ManagedPolicyView | null>(null)
onMounted(async () => {
  await access.load()
  try {
    if (!props.serverOnly) {
      managed.value = (await (preferences.connected ? preferences.read() : undefined))?.managedPolicy ?? null
      policyApplies.value = managed.value?.active ?? false
    }
  } catch {
    // Then it does not show here; the client enforces it all the same.
  }
})
const SERVER_ONLY: Section[] = ['account', 'usage', 'models', 'images', 'hosts', 'users', 'roles', 'ldap', 'sso', 'provisioning', 'audit', 'policy']
// What each section holds, so the filter finds "theme" under Appearance and "LDAP" under Users.
const KEYWORDS: Record<Section, string> = {
  usage: 'tokens cost spend money statistics chart',
  appearance: 'theme light dark mode system colours',
  sessions: 'permission modes ask auto plan bypass new sessions worktree defaults compact idle compaction context',
  sandbox: 'sandbox seatbelt restrict commands bash write paths network hosts proxy allowlist localhost',
  codehosts: 'code hosting github gitlab vcs code host pull request merge request pr connect app oauth gh glab webhook',
  trackers: 'youtrack jira linear github gitlab yandex kaiten issues issue tracker provider connection token oauth board',
  knowledge: 'knowledge sources wiki confluence yandex wiki youtrack knowledge base articles documents linear github gitlab kaiten docs connection sign-in borrow',
  hosts: 'always-on machine host daemon server container cloud remote capacity load workers team isolation',
  remote: 'remote starts start phone mobile dispatch machine slack telegram chat link account defaults relay bot always-on host',
  chat: 'slack telegram chat app bot token signing secret teams mention thread webhook polling botfather',
  hooks: 'hooks pretooluse posttooluse stop sessionstart scripts automation disable trust',
  memory: 'memory auto notes remember forget index project MEMORY.md',
  import: 'import bring claude code migrate memory skills agents commands output styles mcp sessions history',
  models: 'providers llm keys slots default model title effort',
  classifiers: 'auto mode checks classifier decision model rules safe tool call',
  search: 'web search providers searxng brave tavily exa kagi perplexity',
  images: 'image generation pictures picture model imagen gemini gpt-image dall-e openrouter draw icon illustration',
  speech: 'voice dictation microphone read aloud stt tts parakeet whisper piper elevenlabs openai deepgram minimax',
  computer: 'computer use desktop apps control screen recording accessibility permissions click type your chrome real browser sites',
  ssh: 'ssh hosts remote machine server tunnel known hosts key',
  account: 'sign out server user',
  roles: 'roles permissions custom role admin auditor billing access',
  users: 'admin users roles passwords quotas limits spend budget groups auditor billing',
  ldap: 'ldap directory active directory sign in bind',
  sso: 'sso single sign-on oidc saml identity provider okta entra two-factor mfa totp require',
  provisioning: 'user sync scim provisioning okta azure entra tokens groups',
  audit: 'audit log compliance events sign-ins csv export mcp tool calls servers',
  policy: 'organization rules managed policy permission rules sandbox required allowed providers mcp servers plugins marketplaces administrator',
  about: 'version about'
}
const query = ref('')
const allowed = computed(() => SECTIONS.filter((s) => {
  if (props.serverOnly && !SERVER_ONLY.includes(s.key)) return false
  if (s.group !== 'server') return true
  if (s.key === 'policy' && policyApplies.value) return true
  const cap = CAPABILITY[s.key]
  return !cap || access.can(cap)
}))
const sections = computed(() => {
  const q = query.value.trim().toLowerCase()
  return q ? allowed.value.filter(s => `${s.label} ${KEYWORDS[s.key]}`.toLowerCase().includes(q)) : allowed.value
})

// Old links (?settings=general) open Appearance.
const section = computed<Section>({
  get: () => allowed.value.find(s => s.key === modal.section.value)?.key ?? (props.serverOnly ? 'account' : 'appearance'),
  set: v => modal.setSection(v)
})

// New-session defaults, shared with NewSession.vue.
const { prefs: defaults, save } = useSessionDefaults()
const prefs = computed(() => defaults.value)
const worktree = computed({ get: () => prefs.value.worktree ?? false, set: v => save('worktree', v) })
const sessionStore = useSessionStore()
const notifications = computed({
  get: () => sessionStore.deviceSettings.notifications,
  set: v => sessionStore.quietly(sessionStore.updateDeviceSettings({ notifications: v }))
})
</script>

<template>
  <div class="flex min-h-0 flex-1 max-md:flex-col">
    <nav
      :aria-label="tt('Settings sections')"
      class="flex w-[200px] shrink-0 flex-col gap-[2px] overflow-y-auto border-r border-line p-3 max-md:w-full max-md:flex-row max-md:flex-wrap max-md:border-r-0 max-md:border-b"
    >
      <label class="mb-2 flex h-9 shrink-0 items-center gap-2 border border-line px-2.5 text-muted focus-within:border-accent max-md:w-full">
        <UiIcon
          name="search"
          :size="13"
        />
        <input
          v-model="query"
          :placeholder="tt('Search')"
          :aria-label="tt('Search settings')"
          class="min-w-0 flex-1 bg-transparent text-[12.5px] text-strong outline-none placeholder:text-muted"
        >
      </label>
      <template
        v-for="(s, i) in sections"
        :key="s.key"
      >
        <div
          v-if="i > 0 && sections[i - 1]!.group !== s.group"
          class="-mx-3 my-1.5 h-px shrink-0 bg-line max-md:hidden"
        />
        <button
          type="button"
          class="nav-row px-[9px] hover:bg-hover"
          :class="section === s.key ? 'nav-row-current' : ''"
          :aria-current="section === s.key ? 'page' : undefined"
          @click="section = s.key"
        >
          <UiIcon :name="s.icon" />{{ s.label }}
        </button>
      </template>
      <p
        v-if="!sections.length"
        class="m-0 px-[9px] py-2 text-[12px] text-muted"
      >
        {{ tt('Nothing matches.') }}
      </p>
    </nav>

    <div class="min-w-0 flex-1 overflow-y-auto px-(--set-gutter) pt-5 pb-8 [--set-gutter:28px] max-sm:[--set-gutter:16px]">
      <SettingsAppearanceFrame v-if="section === 'appearance'" />

      <SettingsAccountUsage v-else-if="section === 'usage'" />

      <SettingsSessionsSandbox v-else-if="section === 'sandbox'" />

      <SettingsSessionsHooks v-else-if="section === 'hooks'" />

      <SettingsConnectionsCodeHosts v-else-if="section === 'codehosts'" />
      <SettingsHostsFrame v-else-if="section === 'hosts'" />

      <SettingsConnectionsTrackers v-else-if="section === 'trackers'" />
      <SettingsConnectionsKnowledge v-else-if="section === 'knowledge'" />
      <SettingsHostsRemote v-else-if="section === 'remote'" />

      <SettingsChatFrame v-else-if="section === 'chat'" />

      <template v-else-if="section === 'sessions'">
        <template v-if="managed?.active">
          <h2 class="set-h">
            {{ tt('Set by your administrator') }}
          </h2>
          <p class="set-sub">
            {{ tt('This comes first. Nothing here or in a project\'s settings can change it.') }}
          </p>
          <SettingsPolicyNotice
            :policy="managed"
            class="mb-6"
          />
        </template>
        <SettingsSessionsModes />
        <h2 class="set-h">
          {{ tt('New sessions') }}
        </h2>
        <p class="set-sub">
          {{ tt('What the new-session screen starts with. Changing a chip there updates these too.') }}
        </p>
        <UiSettingsRow
          :label="tt('Worktree')"
          :description="tt('Each new session works on its own copy of the repository, on a new branch, so your folder stays as it is. (It uses a git worktree.)')"
        >
          <UiToggle
            v-model="worktree"
            :label="tt('Worktree by default')"
          />
        </UiSettingsRow>
        <UiSettingsRow
          :label="tt('Notifications')"
          :description="tt('Tell this device when a session finishes or needs you. Not synced.')"
        >
          <UiToggle
            v-model="notifications"
            :label="tt('Notifications')"
          />
        </UiSettingsRow>
        <SettingsSessionsCompaction />
        <SettingsSessionsLanguage />
        <SettingsSessionsEditor />
        <SettingsSessionsPullRequests />
        <SettingsSessionsAgents />
      </template>

      <SettingsSessionsMemory v-else-if="section === 'memory'" />

      <SettingsImportFrame v-else-if="section === 'import'" />

      <template v-else-if="section === 'models' || section === 'classifiers'">
        <p
          v-if="section === 'models' && (managed?.restrictProviders || managed?.personalProvidersDisabled)"
          role="status"
          class="m-0 mb-4 border border-default px-3 py-2 text-[12px] text-toned"
        >
          {{ tt('Set by your administrator:') }}
          <template v-if="managed?.restrictProviders">
            {{ tt('only {0} may be used.', [managed.allowedProviders.join(', ') || 'no providers']) }}
          </template>
          <template v-if="managed?.personalProvidersDisabled">
            {{ tt('Personal providers are not allowed.') }}
          </template>
        </p>
        <SettingsModelsProviders
          :key="section"
          :group="section === 'models' ? 'llm' : 'classifier'"
        />
        <template v-if="section === 'models' && !serverOnly">
          <SettingsModelsLocal />
          <SettingsModelsAcp />
        </template>
      </template>

      <SettingsSearchFrame v-else-if="section === 'search'" />
      <SettingsSpeechFrame v-else-if="section === 'speech'" />
      <SettingsModelsImages
        v-else-if="section === 'images'"
        :server-only="serverOnly"
      />
      <SettingsComputerFrame v-else-if="section === 'computer'" />
      <SettingsHostsSsh v-else-if="section === 'ssh'" />

      <SettingsUsersFrame v-else-if="section === 'users'" />

      <SettingsUsersRoles v-else-if="section === 'roles'" />

      <SettingsIdentityLdap v-else-if="section === 'ldap'" />

      <SettingsIdentitySso v-else-if="section === 'sso'" />

      <SettingsIdentityProvisioning v-else-if="section === 'provisioning'" />

      <SettingsAuditFrame v-else-if="section === 'audit'" />

      <SettingsPolicyFrame v-else-if="section === 'policy'" />

      <SettingsAccountProfile v-else-if="section === 'account'" />

      <SettingsAboutFrame v-else />
    </div>
  </div>
</template>
