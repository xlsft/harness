<script setup lang="ts">
import type { PolicyDraft } from '~/composables/settings/usePolicyForm'

defineProps<{ writable: boolean }>()
const policy = defineModel<PolicyDraft>({ required: true })

const POLICY_SECTIONS = {
  permissions: {
    title: tt('Permission rules'),
    description: tt('Set which actions always require approval, are allowed or are blocked.'),
    switches: [
      {
        key: 'managedRulesOnly', label: tt('Only these rules'),
        description: tt('Rules in user, project and local settings are ignored.'),
        toggleLabel: tt('Only the organization\'s permission rules')
      }
    ]
  },
  sandbox: {
    title: tt('Sandbox'),
    description: tt('Choose which commands must run in isolation.'),
    switches: [
      {
        key: 'sandboxRequired', label: tt('Require the sandbox'),
        description: tt('Nobody can turn it off. On a platform without a sandbox yet, commands are refused.')
      },
      {
        key: 'sandboxOutsideRefused', label: tt('Never outside it'),
        description: tt('The way to run one command outside the sandbox is taken away.'),
        toggleLabel: tt('Refuse running outside the sandbox')
      }
    ]
  },
  providers: {
    title: tt('Providers'),
    description: tt('Control which services people can connect to their chats.'),
    switches: [
      {
        key: 'personalProvidersDisabled', label: tt('No personal providers'),
        description: tt('People cannot add or use their own.')
      }
    ]
  },
  machines: {
    title: tt('Always-on machines'),
    description: tt('Choose who can connect machines for background work.'),
    switches: [
      {
        key: 'personalHostsDisabled', label: tt('Only machines an admin added'),
        description: tt('Nobody adds an always-on machine of their own. When the sandbox is required, these machines need one too.')
      }
    ]
  },
  cloud: {
    title: tt('Cloud sessions'),
    description: tt('Decide whether sessions can run in the cloud and when to ask for approval.'),
    switches: [
      {
        key: 'cloudDisabled', label: tt('No cloud sessions'),
        description: tt('Nobody these rules apply to can start a session in the cloud.')
      },
      {
        key: 'cloudBypassPermissionsAllowed', label: tt('Allow skipping permission checks in the cloud'),
        description: tt('Off: a cloud session never runs without asking, whatever is chosen when it starts.')
      }
    ]
  },
  extensions: {
    title: tt('MCP servers'),
    description: tt('Control which external tools are available through MCP.'),
    switches: [
      {
        key: 'externalSkillSearchDisabled', label: tt('Turn off external skill search'),
        description: tt('No search of public skill directories, on the server or on clients. Skills already installed from it stay until you block them.')
      },
      {
        key: 'pluginUiDisabled', label: tt('Turn off plugin panes'),
        description: tt('Plugins show no panes or status-bar items on any device. The rest of a plugin still runs as approved.')
      },
      {
        key: 'remoteStartsDisabled', label: tt('Turn off remote starts'),
        description: tt('No session starts on a machine from the phone, a chat app or another device, even where its owner allows it. Sessions already running stay.')
      },
      {
        key: 'chatAppsDisabled', label: tt('Turn off chat apps'),
        description: tt('Mentions and messages to the Slack app or the Telegram bots start and steer nothing; people get a short notice.')
      },
      {
        key: 'personalChatBotsDisabled', label: tt('Turn off personal chat bots'),
        description: tt('Nobody connects a Telegram bot of their own; the organization\'s bot still works.')
      },
      {
        key: 'pluginUiNetworkDisabled', label: tt('Keep plugin panes offline'),
        description: tt('Plugin panes reach no network, whatever their manifest declares and devices allowed.')
      }
    ]
  },
  tools: {
    title: tt('Tool definitions'),
    description: tt('Choose which tool definitions people can use.'),
    switches: []
  },
  versions: {
    title: tt('Client versions'),
    description: tt('Set the oldest client version allowed to connect.'),
    switches: []
  }
} as const
</script>

<template>
  <template
    v-for="(section, key) in POLICY_SECTIONS"
    :key="key"
  >
    <h3 class="m-0 mt-2 text-[13px] font-semibold text-strong">
      {{ section.title }}
    </h3>
    <p class="set-sub">
      {{ section.description }}
    </p>
    <slot :name="key" />
    <UiSettingsToggle
      v-for="field in section.switches"
      :key="field.key"
      v-model="policy[field.key]"
      :label="field.label"
      :description="field.description"
      :toggle-label="'toggleLabel' in field ? field.toggleLabel : undefined"
      :disabled="!writable"
    />
    <slot
      v-if="key === 'cloud'"
      name="limits"
    />
  </template>
</template>
