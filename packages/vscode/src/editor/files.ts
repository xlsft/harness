import { existsSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import * as vscode from 'vscode'
import type { SessionPanel } from '../panel/panel.ts'
import type { BridgeHandlers } from '../protocol.ts'

/**
 * @param log Extension output for files that cannot be opened.
 * @param getPanel Session panel, available once activation finishes.
 * @returns File navigation, buffer lookup and context commands for this window.
 */
export function createFiles(log: (line: string) => void, getPanel: () => SessionPanel) {
  const readBuffer: BridgeHandlers['readBuffer'] = (req) => {
    const doc = vscode.workspace.textDocuments.find(d => d.uri.scheme === 'file' && d.uri.fsPath === req.path)
    return doc ? { open: true, content: doc.getText(), dirty: doc.isDirty } : { open: false }
  }

  async function openFile(path: string, line: number, endLine: number) {
    // From the transcript this may be any word that looks like a path: only what exists opens.
    if (!isAbsolute(path) || !existsSync(path)) {
      log(`not opening ${path}: no such file`)
      return
    }
    const selection = line > 0 ? new vscode.Range(line - 1, 0, Math.max(endLine, line) - 1, endLine > line ? Number.MAX_SAFE_INTEGER : 0) : undefined
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(path))
    // The panel stays where it is: the file opens next to it.
    await vscode.window.showTextDocument(doc, { viewColumn: vscode.ViewColumn.One, preview: true, selection })
  }

  async function addToContext() {
    const editor = vscode.window.activeTextEditor
    if (!editor || editor.document.uri.scheme !== 'file') {
      void vscode.window.showInformationMessage('Open a file on disk to add it to the context.')
      return
    }
    const panel = getPanel()
    await panel.open(true)
    const s = editor.selection
    if (s.isEmpty) {
      panel.post({ type: 'add-context', path: editor.document.uri.fsPath, lineStart: 0, lineEnd: 0 })
    } else {
      // A selection that ends at the start of a line does not include that line.
      const last = s.end.character === 0 && s.end.line > s.start.line ? s.end.line - 1 : s.end.line
      panel.post({ type: 'add-context', path: editor.document.uri.fsPath, lineStart: s.start.line + 1, lineEnd: last + 1 })
    }
    panel.post({ type: 'focus-composer' })
  }

  async function addFile(uri?: vscode.Uri, all?: vscode.Uri[]) {
    const picked = all?.length ? all : uri ? [uri] : vscode.window.activeTextEditor ? [vscode.window.activeTextEditor.document.uri] : []
    const files = picked.filter(u => u.scheme === 'file')
    if (!files.length) return
    const panel = getPanel()
    await panel.open(true)
    for (const u of files) panel.post({ type: 'add-context', path: u.fsPath, lineStart: 0, lineEnd: 0 })
  }

  return { openFile, readBuffer, addToContext, addFile }
}
