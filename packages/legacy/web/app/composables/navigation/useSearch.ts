// The global search, shared by Meta+F and by screens that open it on a context: the artifacts catalog asks for
// `@artifacts `, so the prefix is already typed and the search starts in that kind.
export function useSearch() {
  const open = useState('search-open', () => false)
  const prefill = useState('search-prefill', () => '')

  function openSearch(context = '') {
    prefill.value = context ? `@${context} ` : ''
    open.value = true
  }

  return { open, prefill, openSearch }
}
