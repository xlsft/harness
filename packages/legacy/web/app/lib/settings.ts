import { tt } from '~~/modules/locales/runtime'
import type { IconName } from '~~/modules/ui/utils/icons'

/** Default destination when opening settings in the client. */
export const SETTINGS_DEFAULT_SECTION = 'appearance'

type Entry = {
  key: string
  label: string
  icon: IconName
  keywords: string
  web?: boolean
} & (
  | { group: 'server', capability: string }
  | { group: 'general' | 'agent' | 'integrations' | 'advanced' | 'product', capability?: string }
)

/**
 * Build the translated settings catalog in display order.
 * @returns Navigation entries filtered by access, client availability and search terms.
 */
export function createSettings() {
  const sections = [
    {
      key: 'appearance', label: tt('Appearance'), icon: 'palette', group: 'general', web: true,
      keywords: 'name logo branding identity theme light dark mode system colours transcript view focus thinking verbose'
    },
    {
      key: 'account', label: tt('Account'), icon: 'lock', group: 'general', web: true,
      keywords: `sign out server user language locale ${tt('Language')}`
    },
    {
      key: 'usage', label: tt('Usage'), icon: 'chart', group: 'general', web: true,
      keywords: 'tokens cost spend money statistics chart'
    },
    {
      key: 'models', label: tt('Models'), icon: 'ai', group: 'agent', web: true,
      keywords: 'providers llm keys slots default model title effort'
    },
    {
      key: 'sessions', label: tt('Sessions'), icon: 'session', group: 'agent', web: true,
      keywords: 'permission modes ask auto plan bypass new sessions worktree defaults compact idle compaction context'
    },
    {
      key: 'classifiers', label: tt('Classifiers'), icon: 'filter', group: 'agent', web: true,
      keywords: 'auto mode checks classifier decision model rules safe tool call'
    },
    {
      key: 'styles', label: tt('Output styles'), icon: 'brush', group: 'agent', web: true,
      keywords: 'presets defaults'
    },
    {
      key: 'memory', label: tt('Memory'), icon: 'doc', group: 'agent', web: true,
      keywords: 'memory auto notes remember forget index project MEMORY.md'
    },
    {
      key: 'search', label: tt('Search'), icon: 'search', group: 'agent', web: true,
      keywords: 'web search providers searxng brave tavily exa kagi perplexity'
    },
    {
      key: 'images', label: tt('Images'), icon: 'image', group: 'agent', web: true,
      keywords: 'image generation pictures picture model imagen gemini gpt-image dall-e openrouter draw icon illustration'
    },
    {
      key: 'speech', label: tt('Speech to text'), icon: 'mic', group: 'agent', web: true,
      keywords: 'voice dictation microphone stt parakeet whisper openai deepgram'
    },
    {
      key: 'tts', label: tt('Text to speech'), icon: 'speaker', group: 'agent', web: true,
      keywords: 'voice read aloud tts piper macOS elevenlabs openai minimax'
    },
    {
      key: 'computer', label: tt('Computer use'), icon: 'monitor', group: 'agent',
      keywords: 'computer use desktop apps control screen recording accessibility permissions click type your chrome real browser sites'
    },
    {
      key: 'codehosts', label: tt('Code hosting'), icon: 'pull-request', group: 'integrations', web: true,
      keywords: 'code hosting github gitlab vcs code host pull request merge request pr connect app oauth gh glab webhook'
    },
    {
      key: 'trackers', label: tt('Issue trackers'), icon: 'tasks', group: 'integrations', web: true,
      keywords: 'youtrack jira linear github gitlab yandex kaiten issues issue tracker provider connection token oauth board'
    },
    {
      key: 'knowledge', label: tt('Knowledge sources'), icon: 'page', group: 'integrations', web: true,
      keywords: 'knowledge sources wiki confluence yandex wiki youtrack knowledge base articles documents linear github gitlab kaiten docs connection sign-in borrow'
    },
    {
      key: 'chat-apps', label: tt('Chat apps'), icon: 'session', group: 'integrations', web: true, capability: 'providers.write',
      keywords: 'telegram bot messenger'
    },
    {
      key: 'cloud', label: tt('Cloud machines'), icon: 'box', group: 'integrations', web: true,
      keywords: 'cloud machines instances hosts capacity'
    },
    {
      key: 'ssh', label: tt('SSH hosts'), icon: 'terminal', group: 'integrations',
      keywords: 'ssh hosts remote machine server tunnel known hosts key'
    },
    {
      key: 'sandbox', label: tt('Sandbox'), icon: 'box', group: 'advanced',
      keywords: 'sandbox seatbelt restrict commands bash write paths network hosts proxy allowlist localhost'
    },
    {
      key: 'hooks', label: tt('Hooks'), icon: 'hook', group: 'advanced',
      keywords: 'hooks pretooluse posttooluse stop sessionstart scripts automation disable trust'
    },
    {
      key: 'import', label: tt('Import'), icon: 'download', group: 'advanced',
      keywords: 'import bring claude code migrate memory skills agents commands output styles mcp sessions history'
    },
    {
      key: 'users', label: tt('Users'), icon: 'list', group: 'server', web: true, capability: 'users.read',
      keywords: 'admin users roles passwords quotas limits spend budget groups auditor billing'
    },
    {
      key: 'roles', label: tt('Permissions'), icon: 'shield', group: 'server', web: true, capability: 'roles.read',
      keywords: 'roles permissions quotas limits spending custom role admin auditor billing access'
    },
    {
      key: 'policy', label: tt('Organization rules'), icon: 'flag', group: 'server', web: true, capability: 'policy.read',
      keywords: 'organization rules managed policy permission rules sandbox required allowed providers mcp servers plugins marketplaces administrator'
    },
    {
      key: 'audit', label: tt('Logging'), icon: 'history', group: 'server', web: true, capability: 'audit.read',
      keywords: 'audit log compliance events sign-ins csv export mcp tool calls servers'
    },
    {
      key: 'sso', label: 'SSO', icon: 'globe', group: 'server', web: true, capability: 'sign_in.read',
      keywords: 'sso single sign-on oidc saml identity provider okta entra two-factor mfa totp require'
    },
    {
      key: 'ldap', label: 'LDAP', icon: 'branch', group: 'server', web: true, capability: 'sign_in.read',
      keywords: 'ldap directory active directory sign in bind'
    },
    {
      key: 'provisioning', label: tt('User sync (SCIM)'), icon: 'refresh', group: 'server', web: true, capability: 'sign_in.read',
      keywords: 'user sync scim provisioning okta azure entra tokens groups'
    },
    {
      key: 'about', label: tt('About'), icon: 'info', group: 'product', web: true,
      keywords: 'version about'
    }
  ] as const satisfies readonly Entry[]

  return {
    allowed(options: { serverOnly?: boolean, managed?: boolean, can: (capability: string) => boolean }) {
      return sections.filter((section: Entry) => {
        if (options.serverOnly && !section.web) return false
        if (section.key === 'chat-apps' && (!options.can('users.read') || !options.can('directory.read'))) return false
        if (!section.capability) return true
        if (section.key === 'policy' && options.managed) return true
        if (section.key === 'roles' && options.can('quotas.read')) return true
        return options.can(section.capability)
      })
    },
    resolveSection(available: readonly typeof sections[number][], requested: string, serverOnly?: boolean) {
      return available.find(section => section.key === requested)?.key ?? (serverOnly ? 'account' : SETTINGS_DEFAULT_SECTION)
    },
    search(available: readonly typeof sections[number][], query: string) {
      const term = query.trim().toLowerCase()
      if (!term) return available
      return available.filter(section => `${section.label} ${section.keywords}`.toLowerCase().includes(term))
    }
  }
}
