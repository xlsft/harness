import type { Options } from './protocol.ts'

/**
 * @param o Client launch options.
 * @returns Arguments for a caller launching the headless process directly.
 */
export function buildArgs(o: Options): string[] {
  const args = ['-p', '--output-format', 'stream-json', '--input-format', 'stream-json']
  const value = (flag: string, v: string | number | undefined) => {
    if (v !== undefined && v !== '') args.push(flag, String(v))
  }
  value('--server', o.server)
  value('--model', o.model)
  value('--effort', o.effort)
  value('--permission-mode', o.permissionMode)
  for (const t of o.allowedTools ?? []) args.push('--allowed-tools', t)
  for (const t of o.disallowedTools ?? []) args.push('--disallowed-tools', t)
  for (const d of o.addDirs ?? []) args.push('--add-dir', d)
  value('--max-turns', o.maxTurns)
  value('--max-budget-usd', o.maxBudgetUsd)
  value('--system-prompt', o.systemPrompt)
  value('--append-system-prompt', o.appendSystemPrompt)
  if (o.jsonSchema) args.push('--json-schema', JSON.stringify(o.jsonSchema))
  if (o.includePartialMessages) args.push('--include-partial-messages')
  value('--resume', o.resume)
  if (o.continue) args.push('--continue')
  value('--session-id', o.sessionId)
  if (o.noSessionPersistence) args.push('--no-session-persistence')
  args.push(...(o.extraArgs ?? []))
  return args
}
