import { ChatProvider } from '~/gen/harness/chat/v1/chat_pb'
// RemoteApi: starting sessions on the user's other machines and chat apps (docs/design/chat.md). Machines, their recent
// folders and the start itself go through harness.relay.v1.RelayService, the chat apps, personal bots and linked
// identities through harness.chat.v1.ChatService; the client forwards both to the server with the user's credentials.
// The server and the target machine decide what may start where; this only shows it.

import type { RecentFolder } from '~/gen/harness/agent/v1/agent_pb'
import type {
  ChatApp, ChatBot, ChatIdentity, ListMyChatIdentitiesResponse, PutChatAppRequest, PutMyChatBotRequest
} from '~/gen/harness/chat/v1/chat_pb'
import type { Host, SpawnSessionRequest } from '~/gen/harness/relay/v1/relay_pb'
import type { MessageFields } from '~~/modules/rpc/runtime/fields'

/** Relay machine with a display name and the device's remote start policy. */
export type MachineView = Pick<Host, 'hostId' | 'deviceId' | 'online' | 'remoteStarts' | 'daemon' | 'lastSeenAt'> & {
  name: Host['deviceName']
}

/** An existing folder on a remote machine. */
export type FolderView = Pick<RecentFolder, 'path' | 'name'> & { branch: RecentFolder['gitBranch'] }

/** The relay adapter builds a nested spawn command from these form fields. */
export type RemoteStartInput = Pick<SpawnSessionRequest, 'hostId'> & {
  folder: string
  mode: string
  message: string
}

/** Chat integrations supported by the client. */
export type ChatKind = 'slack' | 'telegram'

/** Connect provider values for the chat settings tabs. */
export const CHAT_PROVIDER: Record<ChatKind, ChatProvider> = { slack: ChatProvider.SLACK, telegram: ChatProvider.TELEGRAM }

/** Automatic delivery uses a webhook on public HTTPS servers and polling elsewhere. */
export type DeliveryKind = 'auto' | 'webhook' | 'polling'

type Delivery = { delivery: DeliveryKind, activeDelivery: DeliveryKind }

/** Workspace configuration with named provider and delivery modes. */
export type ChatAppView = Omit<MessageFields<ChatApp>, 'provider' | keyof Delivery> & Delivery & {
  provider: ChatKind
}

/** Omitted credentials keep the stored values. */
export type ChatAppInput = Pick<PutChatAppRequest, 'enabled' | 'matchByEmail'>
  & Partial<Pick<PutChatAppRequest, 'botToken' | 'signingSecret'>>
  & { provider?: ChatKind, delivery?: DeliveryKind }

/** Linked account with the named chat provider. */
export type ChatIdentityView = Omit<MessageFields<ChatIdentity>, 'provider'> & { provider: ChatKind }

/** Available integrations and the organization's Telegram bot name without @. */
export type ChatIdentities = Pick<ListMyChatIdentitiesResponse, 'available'> & {
  identities: ChatIdentityView[]
  providers: ChatKind[]
  telegramBot: ListMyChatIdentitiesResponse['telegramBotUsername']
}

/** Personal Telegram bot without a token or provider selector. */
export type ChatBotView = Omit<MessageFields<ChatBot>, 'provider' | keyof Delivery> & Delivery

/** Omit the token to keep the current credential. */
export type ChatBotInput = Pick<PutMyChatBotRequest, 'enabled'>
  & Partial<Pick<PutMyChatBotRequest, 'botToken'>>
  & { delivery: DeliveryKind }

/** Remote sessions and chat integrations available to the signed-in user. */
export interface RemoteApi {
  machines(): Promise<MachineView[]>
  folders(hostId: string): Promise<FolderView[]>
  // Returns the new session's id; it shows up as a remote session of that machine.
  start(input: RemoteStartInput): Promise<string>

  chatApp(provider?: ChatKind): Promise<ChatAppView>
  putChatApp(input: ChatAppInput): Promise<ChatAppView>
  identities(): Promise<ChatIdentities>

  myBot(): Promise<{ bot?: ChatBotView, allowed: boolean }>
  putMyBot(input: ChatBotInput): Promise<ChatBotView>
}

/** The modes a remote start may use: never bypassPermissions. */
export const REMOTE_MODES = ['default', 'acceptEdits', 'plan', 'auto', 'dontAsk'] as const
