// Terminal integration, where it is cheap: terminals started in this window reach this window's bridge, the terminal
// interface opens in one, and the last command of a terminal can go to the agent. Shell integration reports the commands;
// a shell without it has nothing to report.
import type * as vscode from 'vscode'

// How much of a command's output is kept. Terminals can produce without end.
const MAX_OUTPUT = 32 << 10
const EXIT_WAIT_MS = 1000

export interface FinishedCommand {
  command: string
  output: string
  exitCode: number | undefined
}

/** Strips what is for the terminal's eyes: colors, cursor moves and window titles. */
export function plainOutput(text: string): string {
  return text
    // eslint-disable-next-line no-control-regex
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
    // eslint-disable-next-line no-control-regex
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '')
    .replace(/\r\n/g, '\n')
}

export function formatCommand(c: FinishedCommand): string {
  const status = c.exitCode === undefined ? '' : ` (exit code ${c.exitCode})`
  return `Terminal command: \`${c.command}\`${status}\n\`\`\`\n${c.output.trimEnd()}\n\`\`\`\n`
}

interface Capture {
  command: string
  output?: string
  exit?: { code: number | undefined, order: number }
  timer?: ReturnType<typeof setTimeout>
}

/** Tracks the latest completed shell command across terminals in one editor window. */
export class TerminalWatcher implements vscode.Disposable {
  private readonly disposables: vscode.Disposable[]
  private readonly pending = new Map<vscode.TerminalShellExecution, Capture>()
  private sequence = 0
  private published = 0
  private last: FinishedCommand | undefined

  constructor(host: Pick<typeof vscode.window, 'onDidStartTerminalShellExecution' | 'onDidEndTerminalShellExecution'>) {
    this.disposables = [
      host.onDidStartTerminalShellExecution(e => void this.capture(e.execution)),
      host.onDidEndTerminalShellExecution(e => this.finish(e.execution, e.exitCode))
    ]
  }

  private async capture(execution: vscode.TerminalShellExecution) {
    const capture: Capture = { command: execution.commandLine.value }
    this.pending.set(execution, capture)
    let output = ''
    try {
      for await (const chunk of execution.read()) {
        if (!this.pending.has(execution)) return
        output = (output + chunk).slice(-MAX_OUTPUT)
      }
    } catch {
      // The terminal went away: what was read still counts.
    }
    if (!this.pending.has(execution)) return
    capture.output = plainOutput(output)
    if (capture.exit) return this.publish(execution, capture)

    // A shell may close its stream without ever reporting an exit.
    const order = ++this.sequence
    capture.timer = setTimeout(() => this.finish(execution, undefined, order), EXIT_WAIT_MS)
  }

  private finish(execution: vscode.TerminalShellExecution, code: number | undefined, order = ++this.sequence) {
    const capture = this.pending.get(execution)
    if (!capture) return
    capture.exit = { code, order }
    this.publish(execution, capture)
  }

  private publish(execution: vscode.TerminalShellExecution, capture: Capture) {
    if (!capture.exit || capture.output === undefined) return
    clearTimeout(capture.timer)
    this.pending.delete(execution)
    // Slow output from an earlier exit must not replace a more recently finished command.
    if (capture.exit.order < this.published) return
    this.published = capture.exit.order
    this.last = { command: capture.command, output: capture.output, exitCode: capture.exit.code }
  }

  lastCommand(): FinishedCommand | undefined {
    return this.last
  }

  dispose() {
    for (const d of this.disposables) d.dispose()
    for (const capture of this.pending.values()) clearTimeout(capture.timer)
    this.pending.clear()
  }
}
