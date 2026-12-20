import { useCopyText } from './useCopyText'
import { httpLink } from '~/composables/session/useSessionLinks'
import { openExternal } from '~~/modules/platform/desktop'
import type { IconName } from '~~/modules/ui/utils/icons'

/** @returns Context actions for a link, with external navigation restricted to HTTP(S). */
export function useLinkActions() {
  const copy = useCopyText()
  const toast = useToast()

  return (link: HTMLAnchorElement) => {
    const href = link.href
    const text = link.innerText.trim()
    const url = httpLink(link.getAttribute('href') ?? '')
    const items: { label: string, icon: IconName, run: () => Promise<unknown> }[] = [
      { label: tt('Copy link'), icon: 'link', run: () => copy(href, tt('Copied')) }
    ]
    if (text && text !== href) items.push({ label: tt('Copy link text'), icon: 'clipboard', run: () => copy(text, tt('Copied')) })
    if (url) {
      items.push({
        label: tt('Open in external browser'),
        icon: 'external',
        async run() {
          try {
            await openExternal(url)
          } catch {
            toast.add({ title: tt('Could not open the link'), color: 'error' })
          }
        }
      })
    }
    return items
  }
}
