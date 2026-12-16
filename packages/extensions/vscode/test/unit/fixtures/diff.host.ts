function subscribe() {
  return { dispose() {} }
}

/** Keeps URI parts available to the proposed edit controller. */
export const Uri = { from: (parts: object) => parts }
/** Distinguishes diff tabs from the empty active tab. */
export class TabInputTextDiff {}
/** Registers the virtual content provider without starting an editor. */
export const workspace = { registerTextDocumentContentProvider: subscribe }
/** No open tabs or editor events in this window. */
export const window = {
  onDidChangeActiveTextEditor: subscribe,
  tabGroups: {
    activeTabGroup: {}, all: [],
    onDidChangeTabs: subscribe,
    onDidChangeTabGroups: subscribe
  }
}
/** Tests can delay or reject the native diff command independently of context updates. */
export const commands = {
  executeCommand: async (_name: string) => {}
}
