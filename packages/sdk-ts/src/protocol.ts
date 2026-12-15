/** Process settings and optional headless client flags. */
export interface Options {
  /** The binary; default `harness-client` on PATH. */
  binary?: string
  cwd?: string
  /** Added to the process's environment. */
  env?: Record<string, string>
  server?: string
  model?: string
  effort?: 'low' | 'medium' | 'high' | 'xhigh' | 'max'
  permissionMode?: 'default' | 'acceptEdits' | 'plan' | 'auto' | 'dontAsk' | 'bypassPermissions'
  allowedTools?: string[]
  disallowedTools?: string[]
  addDirs?: string[]
  maxTurns?: number
  maxBudgetUsd?: number
  systemPrompt?: string
  appendSystemPrompt?: string
  /** A JSON schema the final message must match; the value comes back as `structured_output`. */
  jsonSchema?: object
  includePartialMessages?: boolean
  resume?: string
  continue?: boolean
  sessionId?: string
  noSessionPersistence?: boolean
  /** Flags this SDK does not know yet. */
  extraArgs?: string[]
}

/** Final outcome of a turn, including usage and any reported errors. */
export interface ResultMessage {
  type: 'result'
  subtype: string
  is_error: boolean
  session_id: string
  uuid: string
  result?: string
  structured_output?: unknown
  errors?: string[]
  interrupted?: boolean
  num_turns: number
  duration_ms: number
  duration_api_ms: number
  total_cost_usd: number
  usage: Record<string, unknown>
  modelUsage?: Record<string, unknown>
  stop_reason?: string | null
  permission_denials: unknown[]
}

/** Session setup or runtime notification from the client. */
export interface SystemMessage {
  type: 'system'
  subtype: string
  session_id: string
  uuid: string
  [key: string]: unknown
}

/** Assistant output grouped into content blocks. */
export interface AssistantMessage {
  type: 'assistant'
  session_id: string
  uuid: string
  message: { role: 'assistant', content: ContentBlock[], model?: string, usage?: Record<string, unknown>, stop_reason?: string | null }
}

/** User input acknowledged by the client, including tool results. */
export interface UserMessage {
  type: 'user'
  session_id: string
  uuid: string
  message: { role: 'user', content: ContentBlock[] }
  client_uuids?: string[]
  tool_use_result?: unknown
}

/** Incremental output sent when partial messages are enabled. */
export interface StreamEventMessage {
  type: 'stream_event'
  session_id: string
  uuid: string
  event: unknown
}

/** A message emitted by the headless JSON stream. */
export type Message = SystemMessage | AssistantMessage | UserMessage | StreamEventMessage | ResultMessage

/** One structured item of user or assistant content. */
export interface ContentBlock {
  type: string
  text?: string
  [key: string]: unknown
}

/** Per-message identifiers for matching acknowledgements. */
export interface SendOptions {
  /** Comes back in `client_uuids` of the user message it became. */
  uuid?: string
}
