// Context window breakdown of a session (AgentService.GetContextUsage) as plain data for the details pane.
// The client computes it: provider token counts where known, ~4 characters per token elsewhere.

import type { ModelInfo } from '~/lib/session/catalog'
import type { SessionState } from './types'
import { tt } from '~~/modules/locales/runtime'
import { ContextUsage_Category, type ContextUsage } from '~/gen/harness/agent/v1/agent_pb'

export type ContextCategoryKey = 'messages' | 'mcp_tools' | 'system_tools' | 'system_prompt' | 'skills' | 'mcp_instructions' | 'buffer' | 'free'

export interface ContextCategory {
  key: ContextCategoryKey
  label: string
  tokens: number
}

export interface ContextMcpTool {
  server: string
  tool: string
  name: string
  description: string
  tokens: number
  // Only its name is in the context until ToolSearch loads it.
  deferred: boolean
}

export interface ContextUsageVM {
  model: string
  window: number
  used: number
  // In display order; they add up to the window.
  categories: ContextCategory[]
  deferredMcpTools: number
  deferredSystemTools: number
  mcpTools: ContextMcpTool[]
  // 0 when auto-compaction is off.
  autocompactThreshold: number
  untilAutocompact: number
  estimated: boolean
  compacting: boolean
}

const CATEGORY: Partial<Record<ContextUsage_Category, { key: ContextCategoryKey, label: string }>> = {
  [ContextUsage_Category.MESSAGES]: { key: 'messages', label: tt('Messages') },
  [ContextUsage_Category.MCP_TOOLS]: { key: 'mcp_tools', label: tt('MCP tools') },
  [ContextUsage_Category.SYSTEM_TOOLS]: { key: 'system_tools', label: tt('System tools') },
  [ContextUsage_Category.SYSTEM_PROMPT]: { key: 'system_prompt', label: tt('System prompt') },
  [ContextUsage_Category.SKILLS]: { key: 'skills', label: tt('Skills') },
  [ContextUsage_Category.MCP_SERVER_INSTRUCTIONS]: { key: 'mcp_instructions', label: tt('MCP server instructions') },
  [ContextUsage_Category.AUTOCOMPACT_BUFFER]: { key: 'buffer', label: tt('Autocompact buffer') },
  [ContextUsage_Category.FREE_SPACE]: { key: 'free', label: tt('Free space') }
}

const CHART = ['bg-chart-1', 'bg-chart-2', 'bg-chart-3', 'bg-chart-4', 'bg-chart-5']

// Series colours, one per category: the content categories take the chart tokens in display order (so they stay
// fixed: messages, MCP tools, system tools, system prompt, then skills or server instructions); the buffer and
// free space stay neutral. Text never wears these.
export function categorySwatches(categories: ContextCategory[]): string[] {
  let i = 0
  return categories.map((c) => {
    if (c.key === 'buffer') return 'bg-dimmed'
    if (c.key === 'free') return 'bg-raised'
    return CHART[i++ % CHART.length]!
  })
}

export function contextUsageFromProto(u: ContextUsage): ContextUsageVM {
  const categories: ContextCategory[] = []
  for (const e of u.categories) {
    const c = CATEGORY[e.category]
    if (c) categories.push({ ...c, tokens: Number(e.tokens) })
  }
  return {
    model: u.model,
    window: Number(u.contextWindow),
    used: Number(u.usedTokens),
    categories,
    deferredMcpTools: Number(u.deferredMcpToolsTokens),
    deferredSystemTools: Number(u.deferredSystemToolsTokens),
    mcpTools: u.mcpTools.map(t => ({ server: t.server, tool: t.tool, name: t.name, description: t.description, tokens: Number(t.tokens), deferred: t.deferred })),
    autocompactThreshold: Number(u.autocompactThreshold),
    untilAutocompact: Number(u.tokensUntilAutocompact),
    estimated: u.estimated,
    compacting: u.compacting
  }
}

const FALLBACK_CONTEXT_WINDOW = 200_000
const CONTEXT_WARNING_PERCENT = 90

/**
 * @param reported Capacity from a loaded breakdown or an agent.
 * @param model Catalog entry, when the session can use the server catalog.
 * @returns The best known window or the existing estimate when no capacity is available.
 */
export function resolveContextWindow(reported: number | undefined, model?: ModelInfo) {
  return reported || model?.contextWindow || FALLBACK_CONTEXT_WINDOW
}

/**
 * @param session Current token count and engine metadata.
 * @param models Harness catalog. Agent model IDs belong to their own namespace.
 * @param usage Breakdown loaded by the expanded details section, including an explicit zero count.
 * @returns The warning estimate and meter values. The footer keeps an unknown agent capacity at zero.
 */
export function resolveSessionContext(session: SessionState, models: readonly ModelInfo[], usage?: ContextUsageVM | null) {
  const { meta } = session
  const agent = meta.engine !== 'harness'
  const model = agent ? undefined : models.find(entry => entry.id === meta.model)
  const reported = Number(meta.acp?.contextWindowTokens ?? 0)
  const used = usage?.used ?? (Number(meta.acp?.contextUsedTokens ?? 0) || session.contextTokens)
  const window = agent ? usage?.window || reported : resolveContextWindow(usage?.window || reported, model)
  const percent = percentOf(used, window)
  const ringWindow = agent ? window : resolveContextWindow(undefined, model)
  return {
    model, used, percent, ringWindow,
    nearLimit: percent >= CONTEXT_WARNING_PERCENT,
    ringPercent: Math.min(100, percentOf(used, ringWindow)),
    breakdown: !meta.unsupported.includes('context_breakdown')
  }
}

// Percent of the window, rounded; 0 when the window is unknown.
export function percentOf(tokens: number, window: number) {
  return window > 0 ? Math.round((tokens / window) * 100) : 0
}

// An MCP tool row's label: "Server · Tool description" (the description's first line, or the tool name).
export function mcpToolLabel(t: ContextMcpTool) {
  const desc = t.description.split('\n')[0]!.trim()
  return `${t.server} · ${desc || t.tool}`
}
