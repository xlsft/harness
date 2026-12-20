/** @returns Side chat requests for selections in the transcript. */
export function useQuoteRequests() {
  const sideChat = useState<string>('quote-side-chat', () => '')
  const { openPane } = usePanes()
  return {
    sideChat,
    startSideChat: (text: string) => {
      sideChat.value = text
      openPane('sidechat')
    }
  }
}

/**
 * @param text Selected passage.
 * @param max Maximum preview length.
 * @returns A single-line side chat preview.
 */
export function quoteLine(text: string, max = 280) {
  const one = text.replace(/\s+/g, ' ').trim()
  return one.length > max ? `${one.slice(0, max - 1)}…` : one
}
