import type { RowMenuItem } from '~/lib/menu'
import { tt } from '~~/modules/locales/runtime'

/** One catalog command, with optional emphasis or pending-state exemption in the detail sheet. */
export type ExtensionAction = RowMenuItem & { key: string, primary?: boolean, navigation?: boolean }

/** Build commands shared by the skill and plugin action owners. */
export const extensionCommands = {
  approval(approved: boolean, change: (value: boolean) => unknown, programs = false): ExtensionAction {
    const label = programs ? tt('Approve: let these run with my rights') : tt('Approve on this device')
    return {
      key: 'approval', primary: !approved, label: approved ? tt('Take back approval') : label,
      run: () => change(!approved)
    }
  },
  toggle(enabled: boolean, disabled: boolean, run: RowMenuItem['run']): ExtensionAction {
    return { key: 'toggle', label: enabled ? tt('Turn off') : tt('Turn on'), disabled, run }
  },
  remove(run: RowMenuItem['run']): ExtensionAction {
    return { key: 'remove', label: tt('Remove'), run }
  },
  menu(open: () => void, actions: ExtensionAction[], approval = false): (RowMenuItem | null)[] {
    const items: (RowMenuItem | null)[] = [{ label: approval ? tt('Open and approve') : tt('Open'), run: open }]
    for (const action of actions) {
      if (action.key === 'remove') items.push(null)
      items.push(action)
    }
    return items
  }
}
